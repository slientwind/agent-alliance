package runtime

import (
	"context"
	"errors"
	"strconv"
	"time"

	"alliance/internal/database"
	"alliance/internal/projects"
	"github.com/jackc/pgx/v5"
	"go.temporal.io/sdk/client"
)

// The caller holds its run lock. Serialize admission across workers in the
// same space until the invocation and its budget reservation commit together.
func claimSpaceSlot(ctx context.Context, tx pgx.Tx, step Step, project string, ticket *int64) (bool, error) {
	var space string
	err := tx.QueryRow(ctx, `select s.id from projects p join spaces s on s.id=p.space_id and s.kind='team'
   where p.id=$1 for no key update of s`, project).Scan(&space)
	if err == pgx.ErrNoRows {
		return true, nil
	}
	if err != nil {
		return false, err
	}
	if ticket == nil {
		_, err = tx.Exec(ctx, "insert into space_dispatch_queue(run_id,ordinal,space_id) values($1,$2,$3)", step.Run, step.Ordinal, space)
	} else {
		_, err = tx.Exec(ctx, "insert into space_dispatch_queue(run_id,ordinal,space_id,ticket) values($1,$2,$3,$4)", step.Run, step.Ordinal, space, *ticket)
	}
	if err != nil {
		return false, err
	}
	tag, err := tx.Exec(ctx, `delete from space_dispatch_queue q using ready_space_dispatch_steps ready
    where (q.run_id,q.ordinal)=(ready.run_id,ready.ordinal) and (q.run_id,q.ordinal)=($1,$2)`, step.Run, step.Ordinal)
	if err != nil {
		return false, err
	}
	if tag.RowsAffected() > 0 {
		return true, nil
	}
	if ticket == nil {
		if _, err := tx.Exec(ctx, "update runs set status='running' where id=$1 and status='queued'", step.Run); err != nil {
			return false, err
		}
		err = projects.TouchRun(ctx, tx, step.Run, project, "running")
	}
	return false, err
}

// Retain a ticket until the worker rechecks the step. A lost signal can be
// resent; membership, resource and budget checks run again before admission.
func (a Activities) wakeSpaceStep(ctx context.Context, c client.Client) error {
	var sendErr error
	err := database.WithTx(ctx, a.Catalog.DB, func(tx pgx.Tx) error {
		var step Step
		err := tx.QueryRow(ctx, `select q.run_id,q.ordinal from ready_space_dispatch_steps ready
      join space_dispatch_queue q using(run_id,ordinal)
      join outbox o on o.run_id=q.run_id and o.sent_at is not null where q.next_wake<=now()
      order by q.ticket limit 1 for update of q skip locked`).Scan(&step.Run, &step.Ordinal)
		if err == pgx.ErrNoRows {
			return nil
		}
		if err != nil {
			return err
		}
		sub, cancel := context.WithTimeout(ctx, 4*time.Second)
		defer cancel()
		sendErr = c.SignalWorkflow(sub, "run/"+step.Run, "", "control", sourceReceiptPrefix+strconv.Itoa(step.Ordinal))
		_, err = tx.Exec(ctx, "update space_dispatch_queue set next_wake=now()+interval '5 seconds' where (run_id,ordinal)=($1,$2)", step.Run, step.Ordinal)
		return err
	})
	return errors.Join(err, sendErr)
}
