import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { hashPassword } from "better-auth/crypto";

const LOCAL_D1_ID = "00000000-0000-4000-8000-000000000001";
const SEED_PASSWORD = "Stablefolio123!";
const NOW = Date.now();

function readDevVars() {
  const varsPath = path.resolve(process.cwd(), ".dev.vars");
  if (!fs.existsSync(varsPath)) {
    console.error(
      "Missing .dev.vars — run `npm run dev:init` first so local encryption keys exist.",
    );
    process.exit(1);
  }
  const map = {};
  for (const rawLine of fs.readFileSync(varsPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    map[key] = val;
  }
  return map;
}

function bytesToBase64(bytes) {
  return Buffer.from(bytes).toString("base64");
}

function base64ToBytes(b64) {
  const buf = Buffer.from(b64, "base64");
  const ab = new ArrayBuffer(buf.length);
  const out = new Uint8Array(ab);
  out.set(buf);
  return out;
}

async function encryptValue(plaintext, keyBase64, aad) {
  const raw = base64ToBytes(keyBase64);
  if (raw.byteLength !== 32) {
    throw new Error("IDENTIFIER_ENCRYPTION_KEY_V1 must be 32 bytes base64.");
  }
  const key = await crypto.subtle.importKey(
    "raw",
    raw,
    { name: "AES-GCM" },
    false,
    ["encrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoder = new TextEncoder();
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(aad) },
    key,
    encoder.encode(plaintext),
  );
  return {
    ciphertext: bytesToBase64(new Uint8Array(cipher)),
    iv: bytesToBase64(iv),
  };
}

function sqlLit(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "NULL";
  if (typeof value === "boolean") return value ? "1" : "0";
  return `'${String(value).replaceAll("'", "''")}'`;
}

function interpolateSql(sql, params = []) {
  let idx = 0;
  return sql.replace(/\?/g, () => {
    if (idx >= params.length) {
      throw new Error("Missing SQL parameter");
    }
    return sqlLit(params[idx++]);
  });
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const isPreviewRemote = args.has("--preview");

  let databaseId = LOCAL_D1_ID;
  let encKey = "";

  if (isPreviewRemote) {
    databaseId = (process.env.PREVIEW_D1_DATABASE_ID ?? "").trim();
    encKey = (process.env.PREVIEW_IDENTIFIER_ENCRYPTION_KEY_V1 ?? "").trim();
    const prodId = (process.env.PROD_D1_DATABASE_ID ?? "").trim();

    if (!databaseId) {
      console.error(
        "Missing PREVIEW_D1_DATABASE_ID. Export your preview D1 database UUID before running db:seed:preview.",
      );
      process.exit(1);
    }
    if (prodId && databaseId === prodId) {
      console.error(
        "Refusing to seed: PREVIEW_D1_DATABASE_ID matches PROD_D1_DATABASE_ID.",
      );
      process.exit(1);
    }
    if (!encKey) {
      console.error(
        "Missing PREVIEW_IDENTIFIER_ENCRYPTION_KEY_V1. Set it to the exact preview encryption key configured in Cloudflare Preview settings.",
      );
      process.exit(1);
    }
  } else {
    const vars = readDevVars();
    encKey = vars.IDENTIFIER_ENCRYPTION_KEY_V1 ?? "";
    if (!encKey) {
      console.error("IDENTIFIER_ENCRYPTION_KEY_V1 is missing in .dev.vars.");
      process.exit(1);
    }
  }

  const passwordHash = await hashPassword(SEED_PASSWORD);

  const seedUsers = [
    {
      id: "seed-user-admin",
      name: "Alex Admin",
      email: "admin@stablefolio.test",
      primaryRole: "horse_owner",
      systemRole: "admin",
      managedBy: null,
    },
    {
      id: "seed-user-owner",
      name: "Sarah Morgan",
      email: "owner@stablefolio.test",
      primaryRole: "horse_owner",
      systemRole: "user",
      managedBy: null,
    },
    {
      id: "seed-user-rider1",
      name: "Maya Morgan",
      email: "rider1@stablefolio.test",
      primaryRole: "rider",
      systemRole: "user",
      managedBy: "seed-user-owner",
    },
    {
      id: "seed-user-rider2",
      name: "Chloe Morgan",
      email: "rider2@stablefolio.test",
      primaryRole: "rider",
      systemRole: "user",
      managedBy: "seed-user-owner",
    },
    {
      id: "seed-user-trainer",
      name: "Sam Ortiz",
      email: "trainer@stablefolio.test",
      primaryRole: "trainer",
      systemRole: "user",
      managedBy: null,
    },
    {
      id: "seed-user-facility",
      name: "Pat Greene",
      email: "facility@stablefolio.test",
      primaryRole: "facility_owner",
      systemRole: "user",
      managedBy: null,
    },
    {
      id: "seed-user-lease",
      name: "Casey Reed",
      email: "lease@stablefolio.test",
      primaryRole: "rider",
      systemRole: "user",
      managedBy: null,
    },
  ];

  const batch = [];

  for (const u of seedUsers) {
    batch.push({
      sql: `INSERT OR IGNORE INTO users
        (id, name, email, email_verified, timezone, unit_system, primary_role, system_role, managed_by_user_id, created_at, updated_at)
        VALUES (?, ?, ?, 1, 'America/New_York', 'imperial', ?, ?, ?, ?, ?)`,
      params: [
        u.id,
        u.name,
        u.email,
        u.primaryRole,
        u.systemRole,
        u.managedBy,
        NOW,
        NOW,
      ],
    });
    batch.push({
      sql: `INSERT OR IGNORE INTO accounts
        (id, user_id, account_id, provider_id, password, created_at, updated_at)
        VALUES (?, ?, ?, 'credential', ?, ?, ?)`,
      params: [`seed-acct-${u.id}`, u.id, u.id, passwordHash, NOW, NOW],
    });
  }

  // Facility + 3 barns (2 under the facility, 1 standalone home barn)
  batch.push({
    sql: `INSERT OR IGNORE INTO facilities (id, name, address, created_by_user_id, created_at, updated_at)
      VALUES ('seed-fac-maple', 'Maple Ridge Equestrian Center', '100 Maple Ridge Rd, Exampleville', 'seed-user-facility', ?, ?)`,
    params: [NOW, NOW],
  });
  batch.push({
    sql: `INSERT OR IGNORE INTO facility_memberships
      (id, facility_id, user_id, role, status, invited_by_user_id, joined_at, created_at, updated_at)
      VALUES ('seed-fm-1', 'seed-fac-maple', 'seed-user-facility', 'facility_admin', 'active', 'seed-user-facility', ?, ?, ?)`,
    params: [NOW, NOW, NOW],
  });

  const seedBarns = [
    [
      "seed-barn-north",
      "seed-fac-maple",
      "North Show Barn",
      "training",
      null,
      "seed-user-trainer",
    ],
    [
      "seed-barn-south",
      "seed-fac-maple",
      "South Training Barn",
      "boarding",
      null,
      "seed-user-facility",
    ],
    [
      "seed-barn-home",
      null,
      "Morgan Family Barn",
      "home",
      "42 Meadow Ln, Exampleville",
      "seed-user-owner",
    ],
  ];

  for (const [id, facId, name, barnType, address, creator] of seedBarns) {
    batch.push({
      sql: `INSERT OR IGNORE INTO barns
        (id, facility_id, name, barn_type, address, is_sample, created_by_user_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      params: [id, facId, name, barnType, address, creator, NOW, NOW],
    });
  }

  // Barn memberships
  const memberships = [
    ["seed-bm-trainer-north", "seed-barn-north", "seed-user-trainer", "trainer", "all"],
    ["seed-bm-owner-north", "seed-barn-north", "seed-user-owner", "owner_member", "selected"],
    ["seed-bm-owner-home", "seed-barn-home", "seed-user-owner", "barn_admin", "all"],
    ["seed-bm-rider1-north", "seed-barn-north", "seed-user-rider1", "rider", "selected"],
    ["seed-bm-rider2-home", "seed-barn-home", "seed-user-rider2", "rider", "selected"],
    ["seed-bm-owner-south", "seed-barn-south", "seed-user-owner", "owner_member", "selected"],
  ];

  for (const [id, barnId, userId, role, scope] of memberships) {
    batch.push({
      sql: `INSERT OR IGNORE INTO barn_memberships
        (id, barn_id, user_id, role, horse_scope, status, invited_by_user_id, joined_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'active', 'seed-user-owner', ?, ?, ?)`,
      params: [id, barnId, userId, role, scope, NOW, NOW, NOW],
    });
  }

  // Fictional sample horses (never real data)
  const seedHorses = [
    {
      id: "seed-horse-juniper",
      barnId: "seed-barn-north",
      barnName: "Juniper",
      registeredName: "Juniper Lane",
      breed: "Warmblood",
      sex: "mare",
      colour: "Bay",
      foalYear: 2016,
      foalDate: "2016-04-12",
      height: 16.2,
      markings: "Small star, left hind sock",
      cogginsDate: "2026-03-15",
      feed: "4 qt senior feed twice daily, free-choice first-cut hay.",
      exercise: "Flat 3 days, jump 1, hack 1, Monday off.",
      arrivedOn: "2025-05-01",
      barnSnapshot: "North Show Barn",
    },
    {
      id: "seed-horse-moose",
      barnId: "seed-barn-home",
      barnName: "Moose",
      registeredName: "Northern Moose",
      breed: "Thoroughbred",
      sex: "gelding",
      colour: "Chestnut",
      foalYear: 2014,
      foalDate: "2014-03-04",
      height: 16.0,
      markings: "Blaze, two white hind stockings",
      cogginsDate: "2026-05-10",
      feed: "3 qt ration balancer, beet pulp, second-cut hay.",
      exercise: "Hacks 4 days, flat lesson Thursday.",
      arrivedOn: "2024-09-15",
      barnSnapshot: "Morgan Family Barn",
    },
    {
      id: "seed-horse-pip",
      barnId: "seed-barn-south",
      barnName: "Pip",
      registeredName: "Pipsqueak Promise",
      breed: "Welsh Pony",
      sex: "mare",
      colour: "Grey",
      foalYear: 2017,
      foalDate: "2017-05-22",
      height: 12.2,
      markings: "Dapple grey",
      cogginsDate: "2026-04-20",
      feed: "Handful of ration balancer, soaked hay, grazing muzzle on pasture.",
      exercise: "Lessons Tuesday and Saturday, pony club monthly.",
      arrivedOn: "2026-01-10",
      barnSnapshot: "South Training Barn",
    },
  ];

  for (const h of seedHorses) {
    batch.push({
      sql: `INSERT OR IGNORE INTO horses
        (id, current_barn_id, barn_name, registered_name, nicknames_json, breed, sex, colour, foal_year, foal_date, height_value, height_unit, markings, coggins_date, feed_notes, exercise_notes, status, arrived_on, created_by_user_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, 'hh', ?, ?, ?, ?, 'active', ?, 'seed-user-owner', ?, ?)`,
      params: [
        h.id,
        h.barnId,
        h.barnName,
        h.registeredName,
        h.breed,
        h.sex,
        h.colour,
        h.foalYear,
        h.foalDate,
        h.height,
        h.markings,
        h.cogginsDate,
        h.feed,
        h.exercise,
        h.arrivedOn,
        NOW,
        NOW,
      ],
    });
    batch.push({
      sql: `INSERT OR IGNORE INTO horse_ownerships
        (id, horse_id, user_id, share_bps, is_primary_owner, starts_at, acquisition_type, created_by_user_id, created_at, updated_at)
        VALUES (?, ?, 'seed-user-owner', 10000, 1, ?, 'initial', 'seed-user-owner', ?, ?)`,
      params: [`seed-own-${h.id}`, h.id, NOW, NOW, NOW],
    });
    batch.push({
      sql: `INSERT OR IGNORE INTO horse_barn_placements
        (id, horse_id, barn_id, barn_name_snapshot, arrived_on, created_by_user_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'seed-user-owner', ?, ?)`,
      params: [
        `seed-pl-${h.id}`,
        h.id,
        h.barnId,
        h.barnSnapshot,
        h.arrivedOn,
        NOW,
        NOW,
      ],
    });
  }

  // Scope selected barn memberships to specific horses
  const scopedLinks = [
    ["seed-bm-owner-north", "seed-horse-juniper"],
    ["seed-bm-rider1-north", "seed-horse-juniper"],
    ["seed-bm-rider2-home", "seed-horse-moose"],
    ["seed-bm-owner-south", "seed-horse-pip"],
  ];
  for (const [mid, hid] of scopedLinks) {
    batch.push({
      sql: `INSERT OR IGNORE INTO barn_membership_horses (membership_id, horse_id, created_at) VALUES (?, ?, ?)`,
      params: [mid, hid, NOW],
    });
  }

  // Direct horse shares (minor riders + lease rider)
  batch.push({
    sql: `INSERT OR IGNORE INTO horse_shares
      (id, horse_id, user_id, role, permissions_json, starts_at, granted_by_user_id, created_at, updated_at)
      VALUES ('seed-share-rider1', 'seed-horse-juniper', 'seed-user-rider1', 'rider', '{"canViewSensitiveIds":true}', ?, 'seed-user-owner', ?, ?)`,
    params: [NOW, NOW, NOW],
  });
  batch.push({
    sql: `INSERT OR IGNORE INTO horse_shares
      (id, horse_id, user_id, role, permissions_json, starts_at, granted_by_user_id, created_at, updated_at)
      VALUES ('seed-share-rider2', 'seed-horse-moose', 'seed-user-rider2', 'rider', NULL, ?, 'seed-user-owner', ?, ?)`,
    params: [NOW, NOW, NOW],
  });
  batch.push({
    sql: `INSERT OR IGNORE INTO horse_shares
      (id, horse_id, user_id, role, permissions_json, starts_at, granted_by_user_id, created_at, updated_at)
      VALUES ('seed-share-lease', 'seed-horse-pip', 'seed-user-lease', 'lease_rider', NULL, ?, 'seed-user-owner', ?, ?)`,
    params: [NOW, NOW, NOW],
  });

  // Encrypted sample identifiers (AES-256-GCM with per-horse AAD)
  const sampleIds = [
    {
      id: "seed-id-juniper-usef",
      horseId: "seed-horse-juniper",
      type: "usef",
      authority: "USEF",
      tier: "Life",
      value: "5550101",
    },
    {
      id: "seed-id-juniper-chip",
      horseId: "seed-horse-juniper",
      type: "microchip",
      authority: "ISO",
      tier: null,
      value: "985112000101010",
    },
    {
      id: "seed-id-moose-usef",
      horseId: "seed-horse-moose",
      type: "usef",
      authority: "USEF",
      tier: "Annual",
      value: "5550202",
    },
  ];

  for (const item of sampleIds) {
    const enc = await encryptValue(
      item.value,
      encKey,
      `${item.horseId}:${item.type}`,
    );
    batch.push({
      sql: `INSERT OR IGNORE INTO horse_identifiers
        (id, horse_id, identifier_type, authority_name, membership_tier, value_ciphertext, value_iv, key_version, created_by_user_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'seed-user-owner', ?, ?)`,
      params: [
        item.id,
        item.horseId,
        item.type,
        item.authority,
        item.tier,
        enc.ciphertext,
        enc.iv,
        NOW,
        NOW,
      ],
    });
  }

  batch.push({
    sql: `INSERT OR IGNORE INTO audit_events
      (id, actor_user_id, entity_type, entity_id, action, after_json, created_at)
      VALUES ('seed-audit-init', 'seed-user-admin', 'system', 'local-seed', 'create', '{"note":"Seeded fictional local test dataset"}', ?)`,
    params: [NOW],
  });

  const compiledBatch = batch.map((entry) => ({
    sql: interpolateSql(entry.sql, entry.params),
  }));

  const cfArgs = [
    "cf",
    "d1",
    "raw",
    databaseId,
    ...(isPreviewRemote ? [] : ["--local"]),
    "--quiet",
    "--batch",
    JSON.stringify(compiledBatch),
  ];

  const stdout = execFileSync("npx", cfArgs, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });

  let inserted = 0;
  try {
    const results = JSON.parse(stdout);
    if (Array.isArray(results)) {
      inserted = results.reduce((sum, r) => sum + (r?.meta?.changes ?? 0), 0);
    }
  } catch {
    // Non-JSON output ignored
  }

  const targetLabel = isPreviewRemote
    ? `Preview D1 (${databaseId})`
    : "Local D1";
  console.log(
    `${targetLabel} seed complete (${inserted} new row${inserted === 1 ? "" : "s"} inserted).`,
  );
  console.log(`Shared local password for all seeded users: ${SEED_PASSWORD}`);
  console.log("Accounts:");
  for (const u of seedUsers) {
    console.log(
      `  - ${u.email.padEnd(26)} (${u.primaryRole}${u.systemRole === "admin" ? ", PLATFORM ADMIN" : ""})`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
