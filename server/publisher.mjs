import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { logAudit } from './db.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const registryPath = path.join(rootDir, 'scripts', 'data', 'cyprus-verified-registry.json');
const STANDARD_CITIES = new Set(['Limassol', 'Nicosia', 'Larnaca', 'Paphos', 'Island-wide']);

export function slugifyEntityId(name, existingIds) {
  const base =
    String(name || 'cyprus-business')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'cyprus-business';

  let candidate = base;
  let n = 2;
  while (existingIds.has(candidate)) {
    candidate = `${base}-${n++}`;
  }
  return candidate;
}

async function triggerVercelDeployHook() {
  const hookUrl = process.env.CTI_VERCEL_DEPLOY_HOOK_URL;
  if (!hookUrl) return { triggered: false };
  try {
    const res = await fetch(hookUrl, { method: 'POST' });
    return { triggered: res.ok, status: res.status };
  } catch (err) {
    return { triggered: false, error: err.message };
  }
}

export async function publishApprovedSubmission(db, submission, adminUserId) {
  const payload = JSON.parse(submission.payload_json);

  if (payload.submissionType === 'correction') {
    const msg = `Correction proposals (${payload.targetListingId || 'unknown'}) cannot be auto-published as new cards. Apply changes to the existing listing manually.`;
    db.prepare(
      `UPDATE submissions
       SET status = 'approved',
           publish_status = 'failed',
           publish_error = ?,
           reviewed_by = ?,
           reviewed_at = ?,
           updated_at = ?
       WHERE id = ?`
    ).run(msg, adminUserId, new Date().toISOString(), new Date().toISOString(), submission.id);
    logAudit(db, submission.id, adminUserId, 'correction_approved_manual_required', {
      targetListingId: payload.targetListingId,
    });
    throw new Error(msg);
  }

  const rawCity = submission.city || payload.city || 'Limassol';
  if (!STANDARD_CITIES.has(rawCity)) {
    const msg = `Custom city "${rawCity}" requires adding to directoryLocations.ts/DirectoryItem before publishing.`;
    logAudit(db, submission.id, adminUserId, 'publish_blocked_custom_city', { city: rawCity });
    throw new Error(msg);
  }

  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf-8'));
  const existingIds = new Set(registry.map((r) => r.id));
  const entityId = slugifyEntityId(payload.name, existingIds);

  const desc = payload.description || '';
  const addr = payload.address || `${rawCity}, Republic of Cyprus`;
  const isoDate = new Date().toISOString().slice(0, 10);

  const newEntry = {
    id: entityId,
    category: submission.category_slug,
    city: rawCity,
    editorialStatus: 'owner-verified',
    name: {
      en: payload.name,
      el: payload.name,
      ru: payload.name,
    },
    agency: {
      en: `Verified Business • ${rawCity}`,
      el: `Επαληθευμένη Επιχείρηση • ${rawCity}`,
      ru: `Проверенная компания • ${rawCity}`,
    },
    description: {
      en: desc,
      el: desc,
      ru: desc,
    },
    address: {
      en: addr,
      el: addr,
      ru: addr,
    },
    ...(Array.isArray(payload.languages) && payload.languages.length > 0 ? { languages: payload.languages } : {}),
    phones: payload.phone ? [payload.phone] : [],
    ...(payload.whatsapp ? { whatsapp: payload.whatsapp } : {}),
    ...(payload.website ? { website: payload.website } : {}),
    contactCheckedOn: isoDate,
    ...(payload.website ? { contactSource: payload.website } : {}),
  };

  registry.push(newEntry);
  fs.writeFileSync(registryPath, JSON.stringify(registry, null, 2) + '\n', 'utf-8');

  // Regenerate verifiedDirectory.ts & freshness.json, then verify build
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  execSync('node scripts/collect-cyprus-businesses.mjs', { cwd: rootDir, stdio: 'pipe' });
  execSync(`${npmCmd} run build`, { cwd: rootDir, stdio: 'pipe' });

  let gitPushed = false;
  let gitError = '';
  if (process.env.CTI_AUTO_GIT_PUSH !== 'false') {
    try {
      execSync(
        'git add scripts/data/cyprus-verified-registry.json src/data/verifiedDirectory.ts src/data/freshness.json',
        { cwd: rootDir, stdio: 'pipe' }
      );
      execSync(`git commit -m "[CYPRUS] Publish approved listing: ${entityId}"`, {
        cwd: rootDir,
        stdio: 'pipe',
      });
      execSync('git push origin main', { cwd: rootDir, stdio: 'pipe' });
      gitPushed = true;
    } catch (gitErr) {
      gitError = gitErr.message || String(gitErr);
      logAudit(db, submission.id, adminUserId, 'git_push_warning', { error: gitError });
    }
  }

  const hookRes = await triggerVercelDeployHook();
  const deployed = gitPushed || Boolean(hookRes.triggered);
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE submissions
     SET status = 'approved',
         publish_status = ?,
         published_entity_id = ?,
         publish_error = ?,
         reviewed_by = ?,
         reviewed_at = ?,
         updated_at = ?
     WHERE id = ?`
  ).run(
    deployed ? 'published' : 'failed',
    entityId,
    deployed ? null : (gitError || 'Auto-deploy (git push / Vercel hook) is not configured on VPS'),
    adminUserId,
    now,
    now,
    submission.id
  );

  logAudit(db, submission.id, adminUserId, deployed ? 'approved_and_published' : 'approved_deploy_pending', {
    entityId,
    gitPushed,
    gitError: gitError || undefined,
    vercelHook: hookRes,
  });

  return { entityId, gitPushed, vercelHook: hookRes, deployed, gitError: gitError || undefined };
}
