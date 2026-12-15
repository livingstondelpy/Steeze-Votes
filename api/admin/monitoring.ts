import { createClient } from "@supabase/supabase-js";

const DEFAULT_PROJECT_ID = "prj_nGkLS0hhetlevOD84nAktdZMJO1I";
const DEFAULT_TEAM_ID = "team_QrWycYxHdapWp1KEEZPUMBND";
const REPO = "livingstondelpy/Steeze-Votes";

function send(res: any, status: number, body: Record<string, unknown>) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  return res.status(status).json(body);
}

async function getJson(url: string, headers: Record<string, string>) {
  const response = await fetch(url, { method: "GET", headers, signal: AbortSignal.timeout(8000) });
  let data: any = null;
  try { data = await response.json(); } catch { /* handled by status below */ }
  if (!response.ok) throw new Error(`provider_http_${response.status}`);
  return data;
}

export default async function handler(req: any, res: any) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return send(res, 405, { error: "Method not allowed." });
  }

  const authHeader = String(req.headers?.authorization ?? "");
  const bearer = authHeader.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!bearer) return send(res, 401, { error: "Admin authentication is required." });

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return send(res, 503, { error: "Server-side Supabase authentication is not configured." });
  }

  const authClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${bearer}` } },
  });
  const { data: userResult, error: userError } = await authClient.auth.getUser(bearer);
  if (userError || !userResult.user) return send(res, 401, { error: "Admin session is invalid or expired." });

  const { data: roleRow, error: roleError } = await authClient
    .from("user_roles")
    .select("role")
    .eq("user_id", userResult.user.id)
    .maybeSingle();
  if (roleError) return send(res, 503, { error: "Admin role could not be verified." });
  if (roleRow?.role !== "admin") return send(res, 403, { error: "Admin access is required." });

  const githubToken = process.env.GITHUB_MONITOR_TOKEN;
  const vercelToken = process.env.VERCEL_MONITOR_TOKEN;
  const projectId = process.env.VERCEL_MONITOR_PROJECT_ID || DEFAULT_PROJECT_ID;
  const teamId = process.env.VERCEL_MONITOR_TEAM_ID || DEFAULT_TEAM_ID;

  const [github, vercel] = await Promise.all([
    (async () => {
      try {
        const githubHeaders: Record<string, string> = {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
        };
        // The repository is public, so read-only workflow visibility can work without a token.
        // A server-side token raises the rate limit and is preferred for production monitoring.
        if (githubToken) githubHeaders.Authorization = `Bearer ${githubToken}`;
        const data = await getJson(
          `https://api.github.com/repos/${REPO}/actions/runs?branch=integration%2Fsteeze-votes-consolidation&per_page=5`,
          githubHeaders,
        );
        return {
          status: "connected",
          access: githubToken ? "authenticated" : "public-api",
          message: githubToken ? undefined : "Using GitHub's public API (shared rate limit). Add GITHUB_MONITOR_TOKEN to the Vercel server environment for higher limits.",
          runs: (data.workflow_runs ?? []).slice(0, 5).map((run: any) => ({
            name: String(run.name ?? "Workflow"),
            status: String(run.status ?? "unknown"),
            conclusion: run.conclusion ? String(run.conclusion) : null,
            runNumber: Number(run.run_number ?? 0),
            branch: String(run.head_branch ?? ""),
            commit: String(run.head_sha ?? "").slice(0, 8),
            url: typeof run.html_url === "string" ? run.html_url : null,
            createdAt: typeof run.created_at === "string" ? run.created_at : null,
            updatedAt: typeof run.updated_at === "string" ? run.updated_at : null,
          })),
        };
      } catch {
        return { status: "error", message: "GitHub Actions could not be queried. Check token scope and repository access." };
      }
    })(),
    (async () => {
      if (!vercelToken) {
        return { status: "not_configured", message: "Add VERCEL_MONITOR_TOKEN to the Vercel server environment." };
      }
      try {
        const data = await getJson(
          `https://api.vercel.com/v6/deployments?projectId=${encodeURIComponent(projectId)}&teamId=${encodeURIComponent(teamId)}&limit=5`,
          { Authorization: `Bearer ${vercelToken}` },
        );
        return {
          status: "connected",
          deployments: (data.deployments ?? []).slice(0, 5).map((deployment: any) => ({
            state: String(deployment.readyState ?? deployment.state ?? "UNKNOWN"),
            target: String(deployment.target ?? "preview"),
            branch: String(deployment.meta?.githubCommitRef ?? ""),
            commit: String(deployment.meta?.githubCommitSha ?? "").slice(0, 8),
            url: typeof deployment.url === "string" ? `https://${deployment.url}` : null,
            createdAt: typeof deployment.createdAt === "number" ? new Date(deployment.createdAt).toISOString() : null,
          })),
        };
      } catch {
        return { status: "error", message: "Vercel deployments could not be queried. Check token scope and project/team access." };
      }
    })(),
  ]);

  return send(res, 200, {
    checkedAt: new Date().toISOString(),
    github,
    vercel,
    runtimeLogsUrl: "https://vercel.com/livingstondelpys-projects/steezevotes/logs",
    githubActionsUrl: "https://github.com/livingstondelpy/Steeze-Votes/actions",
    vercelDeploymentsUrl: "https://vercel.com/livingstondelpys-projects/steezevotes",
    note: "Monitoring is read-only. No deployment, database record, or payment state is modified.",
  });
}
