// Used only by the development route. All simulated LMS state lives in local D1.
import { fail, matches } from "./lms.mjs";

const courses = [
  [101, "001", "Community orientation"],
  [102, "002", "CompanionOne essentials"],
  [103, "003", "Ensure essentials"],
  [104, "004", "Community safety briefing"],
];
const mappings = [
  ["CompanionOne", courses[0]], ["CompanionOne", courses[1]],
  ["Ensure", courses[0]], ["Ensure", courses[2]],
].map(([product, [, code, name]]) => ({product, code, name}));

export async function initializePreview(db, migration, accessMigration, guideMigration, reportMigration) {
  // D1 batches run in one transaction. Reopening the preview preserves user edits.
  const hasRoles=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='portal_access'").first();
  const hasGuides=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='imported_guides'").first();
  const hasReportAccess=hasRoles && await db.prepare("SELECT 1 FROM pragma_table_info('portal_access') WHERE name='report_groups'").first();
  const pending=[...(hasRoles?[]:[migration,accessMigration]),...(hasGuides?[]:[guideMigration]),...(hasReportAccess?[]:[reportMigration])].join("\n--> statement-breakpoint\n");
  const schema = pending.split("--> statement-breakpoint").filter(s => s.trim())
    .map(sql => db.prepare(sql.trim().replace("CREATE TABLE ", "CREATE TABLE IF NOT EXISTS ")
      .replace("CREATE UNIQUE INDEX ", "CREATE UNIQUE INDEX IF NOT EXISTS ")));
  await db.batch([...schema,
    db.prepare("CREATE TABLE IF NOT EXISTS demo_groups (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, key TEXT NOT NULL UNIQUE, auto_enroll INTEGER NOT NULL DEFAULT 0)"),
    db.prepare("CREATE TABLE IF NOT EXISTS demo_courses (id INTEGER PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS demo_group_courses (group_id INTEGER, course_id INTEGER, PRIMARY KEY (group_id,course_id))"),
    db.prepare("CREATE TABLE IF NOT EXISTS demo_members (group_id INTEGER, user_id INTEGER, PRIMARY KEY (group_id,user_id))"),
    db.prepare("CREATE TABLE IF NOT EXISTS demo_enrollments (course_id INTEGER, user_id INTEGER, completed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (course_id,user_id))"),
    db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES('products',?)").bind(JSON.stringify(mappings)),
    ...courses.map(row => db.prepare("INSERT OR IGNORE INTO demo_courses VALUES (?,?,?)").bind(...row)),
    db.prepare("INSERT OR IGNORE INTO demo_groups VALUES (1,'Juniper Grove (Demo)','DEMO-GROVE',1),(2,'Juniper Terrace (Demo)','DEMO-TERRACE',0)"),
    // Use the seed marker inside this transaction so restarts never restore retired courses.
    ...[
      ["demo_group_courses", [[1,101],[1,102],[1,104]]],
      ["demo_members", [[1,21],[1,22],[2,23]]],
      ["demo_enrollments", [[102,21,1],[101,21,0]]],
    ].flatMap(([table, rows]) => rows.map(values => db.prepare(
      "INSERT OR IGNORE INTO " + table + " SELECT " + values.map(() => "?").join(",") +
      " WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key='demo_seed_v1')"
    ).bind(...values))),
    db.prepare("INSERT OR IGNORE INTO settings VALUES ('demo_seed_v1','1')"),
  ]);
}

export function localLms(db) {
  const rows = async (sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;
  async function list(path) {
    if (path === "courses") return rows("SELECT * FROM demo_courses ORDER BY id");
    if (path === "groups") return rows("SELECT id,name FROM demo_groups ORDER BY id");
    const [resource, rawId, relation] = path.split("/");
    const id = Number(rawId);
    if (resource === "groups" && relation === "courses") return rows("SELECT c.* FROM demo_courses c JOIN demo_group_courses g ON g.course_id=c.id WHERE g.group_id=?", id);
    if (resource === "groups" && relation === "users") return rows("SELECT user_id, 'Sample learner ' || user_id AS name FROM demo_members WHERE group_id=?", id);
    if (resource === "courses" && relation === "users") return rows("SELECT user_id FROM demo_enrollments WHERE course_id=?", id);
    fail("Unknown sample catalog.", 400);
  }
  async function one(path, method="GET", body) {
    if (path === "groups" && method === "POST") {
      return db.prepare("INSERT INTO demo_groups(name,key) VALUES(?,?) RETURNING *").bind(body.name,body.key).first();
    }
    const userCourses=path.match(/^users\/(\d+)\/courses$/);
    if(userCourses)return {courses:await rows("SELECT course_id AS id, CASE completed WHEN 1 THEN 'completed' ELSE 'not_attempted' END AS completion_status, completed*100 AS completion_percentage FROM demo_enrollments WHERE user_id=?",Number(userCourses[1]))};
    const group = await db.prepare("SELECT * FROM demo_groups WHERE id=?").bind(Number(path.split("/")[1])).first();
    if (!group) fail("Sample group not found.", 404);
    return group;
  }
  async function call(path, method, body) {
    if (path === "group-courses") {
      const sql = method === "DELETE" ? "DELETE FROM demo_group_courses WHERE group_id=? AND course_id=?"
        : "INSERT OR IGNORE INTO demo_group_courses(group_id,course_id) VALUES(?,?)";
      return db.prepare(sql).bind(body.group_id,body.course_id).run();
    }
    if (path === "enrollments" && method === "POST") return db.prepare("INSERT OR IGNORE INTO demo_enrollments(course_id,user_id) VALUES(?,?)").bind(body.course_id,body.user_id).run();
    fail("Unknown sample operation.", 400);
  }
  async function setAutoEnroll(id, enabled) {
    await db.prepare("UPDATE demo_groups SET auto_enroll=? WHERE id=?").bind(Number(enabled),id).run();
  }
  return {list,one,call,setAutoEnroll,findGroups:async name=>matches(await list("groups"),name)};
}
