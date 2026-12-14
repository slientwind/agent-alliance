const uuid = "[a-f\\d]{8}(?:-[a-f\\d]{4}){3}-[a-f\\d]{12}";
const anchors = new RegExp(
  `^(?:(?:review-${uuid}|deliver)-[1-9]\\d{0,9}|feedback-${uuid}-[1-9]\\d{0,9}-[1-9]\\d{0,9}|(?:mention|question|handoff)-${uuid}|(?:dispatch|receipt)-${uuid}-[1-9]\\d{0,9}-\\d{1,10}|delivery-(?:distribution|coverage))$`,
  "i",
);
const projectID = new RegExp(`^${uuid}$`, "i");

export function reviewAnchor(value: string | null) {
  return value && anchors.test(value) ? value : "";
}

export function mutationAnchor(hash: string) {
  return RegExp(`^#mutation-${uuid}$`, "i").test(hash) ? hash.slice(1).toLowerCase() : "";
}

export function loginReturnPath(location: Pick<Location, "search" | "hash"> & Partial<Pick<Location, "pathname">>) {
  const params = new URLSearchParams(location.search);
  const service = params.get("service");
  if (service && projectID.test(service)) return "/?service=" + service;
  const route = location.pathname?.match(/^\/chat\/([^/]+)\/?$/)?.[1];
  const project = route ?? location.hash.slice(1);
  if (!projectID.test(project)) {
    if (location.pathname && /^\/(?:tasks|inbox|knowledge|team(?:\/(?:usage|quality|models|members))?|tools|skills|agents(?:\/connect)?|automations|admin(?:\/(?:monitor|models|integrations|releases|members|governance))?)$/.test(location.pathname)) return location.pathname;
    return "/";
  }
  const task = reviewAnchor(params.get("task"));
  if (route) {
    const mutation = mutationAnchor(location.hash);
    const base = "/chat/" + project;
    if (task || mutation) return base + (task ? "?task=" + encodeURIComponent(task) : "") + (mutation ? "#" + mutation : "");
    const positive = (key: string) => /^[1-9]\d{0,8}$/.test(params.get(key) || "");
    if (positive("plan") && positive("step")) return base + "?plan=" + params.get("plan") + "&step=" + params.get("step");
    if (params.get("view") === "activity") return base + "?view=activity";
    if (projectID.test(params.get("artifact") || "")) return base + "?artifact=" + params.get("artifact") + (positive("version") ? "&version=" + params.get("version") : "");
    return base;
  }
  return (task ? "/?task=" + encodeURIComponent(task) : "/") + location.hash;
}
