"""Exercise the React workspace with real Go services and a local TLS text model."""
import contextlib
import http.cookiejar
import http.server
import json
import os
from pathlib import Path
import secrets
import socket
import ssl
import subprocess
import tempfile
import threading
import time
import urllib.parse
import urllib.request
import uuid
import zipfile

ROOT = Path(__file__).resolve().parents[1]
HOST = "127.0.0.1"


class Provider(http.server.BaseHTTPRequestHandler):
    def reply(self, data):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_PATCH(self):
        self.server.purchase_writes += 1
        key = self.headers.get("Idempotency-Key")
        if (not self.path.startswith("/orders/PR-") or not key or str(uuid.UUID(key)) != key or
                self.headers.get("Authorization") != "Bearer " + self.server.erp or
                self.headers.get("If-Match") != '"order-v17"' or
                json.loads(self.rfile.read(int(self.headers["Content-Length"]))) != {"supplier": "禾森包装"}):
            self.send_error(400)
            return
        self.server.purchase_key = key
        self.reply({"pending": True})  # Simulate an accepted order with a lost receipt.

    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        if self.headers.get("Authorization") == "Bearer " + self.server.erp:
            if url.path.startswith("/orders/PR-"):
                return self.reply({"supplier": "待选择", "etag": '"order-v17"'})
            if self.server.purchase_key and url.path == "/receipts/" + self.server.purchase_key:
                self.server.receipt_reads += 1
                return self.reply({"idempotency_key": self.server.purchase_key, "reference": "PO-TEST-042"})
        if (url.path != "/stock" or self.headers.get("Authorization") != "Bearer " + self.server.grant or
                urllib.parse.parse_qs(url.query) != {"employee": ["E1"], "department": ["D1"]}):
            self.send_error(403)
            return
        self.reply([{"employee": employee, "department": dept, "sku": sku, "available": qty, "safety": 80}
                    for employee, dept, sku, qty in (("E1", "D1", "华东仓纸箱", 57),
                                                     ("E2", "D1", "其他员工数据", 99),
                                                     ("E1", "D2", "其他部门数据", 91))])

    def do_POST(self):
        if self.path in ("/introspect", "/token"):
            form = urllib.parse.parse_qs(self.rfile.read(int(self.headers["Content-Length"])).decode())
            if form.get("token" if self.path == "/introspect" else "subject_token") != [self.server.subject]:
                self.send_error(403)
                return
            if self.path == "/introspect":
                self.reply({"active": True, "iss": self.server.issuer, "sub": "lin", "aud": ["team"],
                            "exp": int(time.time()) + 900, "employee_no": "E1", "dept_id": "D1"})
            else:
                self.reply({"access_token": self.server.grant, "token_type": "Bearer", "expires_in": 600})
            return
        if self.path != "/v1/chat/completions":
            self.send_error(404)
            return
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        message = "报价明细\n\n|供应商|含税到厂价|\n|---|---|\n|橙禾纸业|285|\n|禾森包装|265|"
        if "千件总价" in str(request["messages"]):
            message = "报价明细\n\n|供应商|含税到厂价|千件总价|\n|---|---|---|\n|禾森包装|260|260000|\n|橙禾纸业|285|285000|"
        context = str(request["messages"])
        if "交付前检查" in context and "核对数字、出处、格式和待确认项" in context:
            message = "已按团队核对要求执行" + message
        if "到厂价核算 v1" in context and "报价单解析 v1" in context and "任务场景为采购比价" in context:
            message = "按采购口径核对" + message
        if ("缺少运费明细，请重传回执" in context and "纸箱运费合计123元。" in context
                and "这句话不允许带入本次模型" not in context):
            message = "仅核对选中回执。" + message
        if "核对临时补货计划" in context:
            if request["model"] == "主用":
                self.send_error(503)
                return
            message = "备用通道已完成补货计划核对。"
        if "个人盘点制度" in context:
            message = "请按个人盘点制度核对本次盘点记录。"
        if "未发布的私有草稿" in context:
            message = "初稿只在个人空间核对。"
            if "整理公开简报" in context:
                message = "团队简报已按交付周期整理。"
        if "查华东仓安全库存缺口" in context and any(
                tool.get("function", {}).get("name") == "query_business_view" for tool in request.get("tools", [])):
            if request["messages"][-1]["role"] != "tool":
                args = {"viewId": self.server.view, "dimensions": ["sku", "available", "safety"]}
                self.reply({"id": "view", "model": "fixture", "choices": [{"index": 0, "finish_reason": "tool_calls",
                            "message": {"role": "assistant", "content": "", "tool_calls": [{"id": "inventory",
                            "type": "function", "function": {"name": "query_business_view", "arguments": json.dumps(args)}}]}}],
                            "usage": {"prompt_tokens": 60, "completion_tokens": 32, "total_tokens": 92}})
                return
            if ("华东仓纸箱" not in context or "其他员工数据" in context or "其他部门数据" in context
                    or "57" not in context or "80" not in context):
                message = "库存权限或数据校验未通过"
            else:
                message = "华东仓纸箱可用库存 57 件，安全库存 80 件，缺口 23 件。"
        prompt = request["messages"][0]["content"]
        if "选择一至六个原文" in prompt:
            message = json.dumps({"terms": ["到厂价", "含税", "报价回函"]}, ensure_ascii=False)
        elif "使用上一步查得的原文" in prompt and "供应商确认含税到厂价为每箱285元" in context:
            message = json.dumps({"answer": "每箱285元", "references": [1]}, ensure_ascii=False)
        body = json.dumps({
            "id": "fixture", "model": "fixture",
            "choices": [{"index": 0, "message": {"role": "assistant", "content": message},
                         "finish_reason": "stop"}],
            "usage": {"prompt_tokens": 60, "completion_tokens": 32, "total_tokens": 92},
        }).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def free_port():
    with socket.socket() as sock:
        sock.bind((HOST, 0))
        return sock.getsockname()[1]


def wait_ready(url, process):
    for _ in range(180):
        if process.poll() is not None:
            raise RuntimeError("Local service stopped during startup")
        try:
            with urllib.request.urlopen(url, timeout=2) as response:
                if response.status == 200:
                    return
        except OSError:
            time.sleep(0.25)
    raise RuntimeError(f"Local service did not become ready at {url}")


def bootstrap(api, env, endpoint):
    client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def post(path, **data):
        req = urllib.request.Request(api + "/api/" + path, json.dumps(data).encode(),
                                     {"Content-Type": "application/json", "Idempotency-Key": secrets.token_hex(16)})
        with client.open(req, timeout=20) as response:
            return json.loads(response.read() or b"{}")

    post("initialize", name="林岚", enterprise="协作测试", email="lin@example.test",
         token=env["BOOTSTRAP_TOKEN"], password=env["WORKBENCH_TEST_PASSWORD"])
    model = post("resources", name="本地文本模型", endpoint=endpoint, model="fixture",
                 estimate="0.2", key=secrets.token_hex(16))
    for name in ("报价助手", "交期助手", "汇总助手", "库存助手"):
        instructions = "查华东仓安全库存缺口" if name == "库存助手" else "冬季包材供应商比价，请核对原文"
        agent = post("agents", name=name, instructions=instructions,
                     resource=model["id"], resourceRevision=1)
        base = "agents/" + agent["id"]
        trial = post(base + "/validate", revision=1, input="核对报价", expected="禾森包装", authorizeOneCall=True)
        if trial["status"] != "passed":
            raise RuntimeError("Fixture model validation failed")
        post(base + "/publish", revision=1)


def stop(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=8)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def main():
    with tempfile.TemporaryDirectory() as tmp, contextlib.ExitStack() as stack:
        folder = Path(tmp)
        # Minimal packages match the Office upload contract in brandkit_test.go.
        for suffix, part, root in [("docx", "word/document.xml", "document"),
                                   ("pptx", "ppt/presentation.xml", "presentation"),
                                   ("xlsx", "xl/workbook.xml", "workbook")]:
            with zipfile.ZipFile(folder / ("test." + suffix), "w") as package:
                package.writestr("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
                package.writestr(part, "<" + root + "/>")
        for name in ("api", "worker"):
            subprocess.run(["go", "build", "-o", folder / name, "./cmd/" + name],
                           cwd=ROOT / "backend", check=True)
        crt, key = folder / "cert", folder / "key"
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-keyout", key,
                        "-out", crt, "-nodes", "-days", "1", "-subj", "/CN=localhost",
                        "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1"],
                       check=True, stderr=subprocess.DEVNULL)
        provider = stack.enter_context(http.server.ThreadingHTTPServer((HOST, 0), Provider))
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.load_cert_chain(crt, key)
        provider.socket = tls.wrap_socket(provider.socket, server_side=True)
        threading.Thread(target=provider.serve_forever, daemon=True).start()
        stack.callback(provider.shutdown)
        model = f"{HOST}:{provider.server_port}"
        provider.subject = secrets.token_hex(24)
        provider.erp = secrets.token_hex(32)
        provider.purchase_key = ""
        provider.purchase_writes = provider.receipt_reads = 0
        provider.grant = secrets.token_hex(24)
        provider.view = str(uuid.uuid4())
        provider.issuer = "https://" + model
        password = secrets.token_hex(32)

        containers = {}

        def container(port, *args):
            cid = subprocess.check_output(["docker", "run", "--rm", "-d", "-p", f"{HOST}::{port}", *args],
                                          env=dict(os.environ, POSTGRES_PASSWORD=password), text=True).strip()
            containers[port] = cid
            stack.callback(subprocess.run, ["docker", "stop", "-t", "1", cid], stdout=subprocess.DEVNULL)
            return subprocess.check_output(["docker", "port", cid, str(port)], text=True).strip()

        database = container(5432, "-e", "POSTGRES_PASSWORD", "pgvector/pgvector:pg16")
        temporal = container(7233, "--entrypoint", "temporal", "temporalio/auto-setup:1.28.1",
                             "server", "start-dev", "--ip", "0.0.0.0", "--headless")
        api = f"{HOST}:{free_port()}"
        retry_port = free_port()
        while api == f"{HOST}:{retry_port}":
            retry_port = free_port()
        # Only ephemeral test configuration reaches the API and Worker.
        env = dict(PATH=os.environ["PATH"], HOME=os.environ["HOME"], COOKIE_SECURE="false",
                   DATABASE_URL=f"postgres://postgres:{password}@{database}/postgres?sslmode=disable&jit=off",
                   API_ADDR=api, TEMPORAL_ADDR=temporal, AGENT_ALLOWED_HOSTS=f"{model},{HOST}:{retry_port}",
                   BUSINESS_CA_FILE=str(crt), PROVIDER_CA_FILE=str(crt), BOOTSTRAP_TOKEN=secrets.token_hex(32),
                   RESOURCE_KEY=secrets.token_hex(32), WORKBENCH_TEST_PASSWORD=secrets.token_hex(24))
        api = "http://" + api

        def start(command, cwd, settings):
            process = subprocess.Popen(command, cwd=cwd, env=settings, stdout=subprocess.DEVNULL)
            stack.callback(stop, process)
            return process

        wait_ready(api + "/api/instance", start([folder / "api"], folder, env))
        bootstrap(api, env, "https://" + model + "/v1")
        # Seed an unresolved topic in the disposable team before browser acceptance.
        subprocess.run(["docker", "exec", "-i", containers[5432], "psql", "-Xq", "-v", "ON_ERROR_STOP=1",
                        "-U", "postgres"], check=True, text=True, input="""
INSERT INTO kb_gap_clusters(space_id,topic_summary,terms,ask_count)
SELECT id,'冬季冷链包装保温标准',ARRAY['冷链','包装'],6 FROM spaces WHERE kind='team';
-- Previously reviewed metadata. The disabled source cannot initiate requests.
WITH src AS (
 INSERT INTO ecosystem_sources(name,kind,endpoint,cron,created_by,enabled)
 SELECT '离线样本','mcp_registry','https://registry.example.test/tools','0 0 1 1 *',id,false
 FROM members WHERE email='lin@example.test' RETURNING id
), item AS (
 INSERT INTO ecosystem_catalog(source_id,source_revision,upstream_key,upstream_version,upstream_digest,kind,name,description)
 SELECT id,1,'team/catalog','1.0',repeat('b',64),'mcp','库存列校验','检查表格列名' FROM src RETURNING id
)
INSERT INTO ecosystem_candidate_reviews(catalog_id,status,report)
SELECT id,'clean','{"status":"clean","license":"MIT"}'::jsonb FROM item;
""")
        worker = start([folder / "worker"], folder, env)
        port = free_port()
        origin = f"http://{HOST}:{port}"
        vite = """import {createServer} from "vite";
        const server = await createServer({configFile:false, cacheDir:process.env.WORKBENCH_CACHE,server:{
          host:"127.0.0.1",port:Number(process.env.PORT),strictPort:true,proxy:{"/api":process.env.API}
        }});
        await server.listen();"""
        web = start(["node", "--input-type=module", "-e", vite], ROOT / "frontend",
                    dict(os.environ, PORT=str(port), API=api, WORKBENCH_CACHE=str(folder / "vite-cache")))
        wait_ready(origin + "/api/instance", web)
        if worker.poll() is not None:
            raise RuntimeError("Worker stopped")
        subprocess.run(["node", "tests/team-workbench.mjs"], cwd=ROOT / "frontend", check=True,
                       env=dict(os.environ, SMOKE_ORIGIN=origin, WORKBENCH_TEST_DAG="1",
                                WORKBENCH_FIXTURE_ENDPOINT="https://" + model + "/v1",
                                WORKBENCH_TEST_ERP=provider.erp,
                                WORKBENCH_TEST_VIEW=provider.view, WORKBENCH_TEST_SUBJECT=provider.subject,
                                WORKBENCH_RETRY_PORT=str(retry_port), WORKBENCH_TEST_TLS=str(folder),
                                WORKBENCH_TEST_WORKER="1", WORKBENCH_TEST_PASSWORD=env["WORKBENCH_TEST_PASSWORD"]))
        if provider.purchase_writes != 1 or not provider.receipt_reads:
            raise RuntimeError("Expected exactly one ERP write followed by receipt reconciliation")
        # Replay the authorization checks inside the disposable database only.
        # Roll back the simulated loss of review rights before shutdown.
        subprocess.run(["docker", "exec", "-i", containers[5432], "psql", "-Xq", "-v", "ON_ERROR_STOP=1",
                        "-U", "postgres"], check=True, text=True, input="""
BEGIN;
DO $$
DECLARE batch uuid;
BEGIN
 SELECT run_id INTO STRICT batch FROM review_branch_receipts;
 UPDATE feedback SET state='required', candidate_version=null
   WHERE id=(SELECT feedback_id FROM review_branch_receipts WHERE run_id=batch);
 IF NOT review_branch_allowed(batch) THEN RAISE EXCEPTION 'review authorization missing'; END IF;
 UPDATE project_members SET can_review=false WHERE (project_id,member_id)=
   (SELECT project_id,actor FROM runs WHERE id=batch);
 IF review_branch_allowed(batch) THEN RAISE EXCEPTION 'revoked reviewer still authorized'; END IF;
 IF EXISTS(SELECT FROM runs r JOIN review_branch_receipts b ON b.run_id=r.id
     WHERE r.id=batch AND task_receipt_allowed(r.id,b.ordinal,task_step_responsible(r.project_id,r.plan_version,b.ordinal)))
 THEN RAISE EXCEPTION 'receipt still authorized after revocation'; END IF;
END $$;
ROLLBACK;
""")
        print("checked revocation of review and receipt authority")


if __name__ == "__main__":
    main()
