package knowledgesync

import (
	"errors"
	"net/http"
	"strings"
	"unicode/utf8"

	"alliance/internal/database"
	"alliance/internal/identity"
	"alliance/internal/web"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type knowledgeNote struct{ Title, Body string }

func (n *knowledgeNote) validate() bool {
	n.Title = strings.TrimSpace(n.Title)
	n.Body = strings.TrimSpace(n.Body)
	return !web.Blank(n.Title) && !web.Blank(n.Body) && utf8.RuneCountInString(n.Title) <= 60 &&
		!strings.ContainsAny(n.Title, "\r\n\x00") && !strings.ContainsRune(n.Body, 0) && len(n.Body) <= 100<<10
}

// Text entered by a member is a new document, never a signed artifact or
// an update to a trusted source. Keep idempotency local to this actor and space.
func (s Server) addNote(w http.ResponseWriter, r *http.Request, actor identity.Member) error {
	space, key := r.PathValue("space"), r.Header.Get("Idempotency-Key")
	if !validID(space) || !validID(key) {
		return web.Fail(422, "请检查知识空间与提交编号")
	}
	var note knowledgeNote
	if err := web.ReadLimited(w, r, &note, 640<<10); err != nil {
		return err
	}
	if !note.validate() {
		return web.Fail(422, "请填写 1 到 60 字的资料名称和不超过 100 KB 的正文")
	}
	ctx := r.Context()
	collection := uuid.NewSHA1(uuid.MustParse(space), []byte("manual-notes")).String()
	source := "note/" + actor.ID + "/" + key
	var id string
	status := http.StatusCreated
	err := database.WithTx(ctx, s.DB, func(tx pgx.Tx) error {
		if err := lockCollectionSpace(ctx, tx, space, actor.ID); err != nil {
			return err
		}
		var kind string
		if err := tx.QueryRow(ctx, "select kind from spaces where id=$1", space).Scan(&kind); err != nil {
			return err
		}
		if kind != "team" && kind != "personal" {
			return web.Fail(403, "请在当前团队或个人空间补充资料")
		}
		_, err := tx.Exec(ctx, `insert into kb_collections(id,space_id,name,sync_provider,acl_mode,sync_status,maintainer)
  values($1,$2,'补充资料','manual','space','ready',$3) on conflict(id) do nothing`, collection, space, actor.ID)
		if err != nil {
			return err
		}
		err = tx.QueryRow(ctx, `select 1 from kb_collections where id=$1 and space_id=$2 and enabled and privacy_state='active'
  and sync_provider='manual' and acl_mode='space' for share`, collection, space).Scan(new(int))
		if errors.Is(err, pgx.ErrNoRows) {
			return web.Fail(409, "补充资料目录不可用，请联系空间管理员")
		}
		if err != nil {
			return err
		}
		hash, _, err := s.Objects.Put(ctx, tx, strings.NewReader(note.Body), 100<<10)
		if err != nil {
			return err
		}
		err = tx.QueryRow(ctx, `insert into kb_documents(collection_id,space_id,remote_id,title,media_type,source_revision,current_object_hash,maintainer,sensitivity)
   values($1,$2,$3,$4,'text/plain',$5,$6,$7,'internal') on conflict(collection_id,remote_id) do nothing returning id`,
			collection, space, source, note.Title, "sha256:"+hash, hash, actor.ID).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			status = http.StatusOK
			err = tx.QueryRow(ctx, `select id from kb_documents where collection_id=$1 and remote_id=$2 and title=$3
     and current_object_hash=$4 and doc_status='active' and source_state='present' and kb_document_readable(id,$5)`,
				collection, source, note.Title, hash, actor.ID).Scan(&id)
			if errors.Is(err, pgx.ErrNoRows) {
				return web.Fail(409, "原提交内容或可见范围已变化，请重新核对")
			}
			return err
		}
		if err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, `insert into kb_document_versions(document_id,version,source_revision,object_hash,media_type)
   values($1,1,$2,$3,'text/plain')`, id, "sha256:"+hash, hash); err != nil {
			return err
		}
		// A confirmed note can be referenced by the very next conversation turn.
		if err = s.copyPlainChunks(ctx, tx, id, 1, hash, true); err != nil {
			return err
		}
		return database.Audit(ctx, tx, actor.ID, "knowledge.note.create", id, map[string]string{"space": space, "collection": collection})
	})
	if err != nil {
		return err
	}
	return web.JSON(w, status, map[string]string{"documentId": id})
}
