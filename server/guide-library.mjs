import {fail,idOf,normalize} from "./lms.mjs";

// Completed requests are the durable revisions. The TalentLMS group ID is the guide ID.
const verified = `SELECT rowid AS sequence,id,name,CAST(json_extract(payload,'$.gid') AS INTEGER) AS gid,
  COALESCE(json_extract(payload,'$.verifiedAt'),created) AS updated
  FROM requests WHERE status='done' AND CAST(json_extract(payload,'$.gid') AS INTEGER)>0`;

export async function listGuides(db) {
  const {results}=await db.prepare(`WITH verified AS (${verified}), ranked AS (
    SELECT *, ROW_NUMBER() OVER (PARTITION BY gid ORDER BY updated DESC,sequence DESC) AS position,
    COUNT(*) OVER (PARTITION BY gid) AS revisions FROM verified
  ), directory AS (
    SELECT r.gid,CASE WHEN i.updated>=r.updated THEN i.name ELSE r.name END AS name,
      MAX(r.updated,COALESCE(i.updated,0)) AS updated,r.revisions,r.id AS latestRequest
      FROM ranked r LEFT JOIN imported_guides i ON i.gid=r.gid WHERE r.position=1
    UNION ALL SELECT i.gid,i.name,i.updated,0,NULL FROM imported_guides i
      WHERE NOT EXISTS (SELECT 1 FROM ranked r WHERE r.gid=i.gid)
  ) SELECT * FROM directory ORDER BY name COLLATE NOCASE,gid`).all();
  return results;
}

export async function hasSavedGuide(db,gid){
  return Boolean(await db.prepare(`SELECT 1 FROM imported_guides WHERE gid=?
    UNION ALL SELECT 1 FROM requests WHERE status='done' AND CAST(json_extract(payload,'$.gid') AS INTEGER)=? LIMIT 1`).bind(gid,gid).first());
}

const easternDay=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"});

export async function lastOvernightCheck(db){
  const row=await db.prepare("SELECT json_extract(value,'$.report') AS report FROM settings WHERE key='overnight_groups'").first();
  return row?.report?JSON.parse(row.report):null;
}

export async function importGroupGuides(db,lms,{overnight=false,started=Date.now()}={}){
  let baseline=null;
  if(overnight){
    const row=await db.prepare("SELECT value FROM settings WHERE key='overnight_groups'").first();
    const saved=row?JSON.parse(row.value):null;
    if(saved&&easternDay.format(saved.report.checkedAt)===easternDay.format(started))return saved.report;
    if(saved)baseline=new Set(saved.ids);
    else if(await db.prepare("SELECT 1 FROM settings WHERE key='group_import_at'").first()){
      const {results}=await db.prepare("SELECT gid FROM imported_guides").all();
      baseline=new Set(results.map(group=>group.gid));
    }
  }
  const groups=new Map();
  for(const group of await lms.list("groups")){
    const id=idOf(group,"group");
    if(typeof group.name!=="string"||!group.name.trim())fail("TalentLMS returned a group without a name. Retry the import.",502);
    groups.set(id,group.name);
  }
  const previous=new Set((await listGuides(db)).map(guide=>guide.gid));
  const entries=[...groups];
  const statements=[];
  // Commit the full index and its timestamp together so an interrupted import is safe to retry.
  for(let i=0;i<entries.length;i+=100){
    statements.push(db.prepare(`INSERT INTO imported_guides(gid,name,updated)
      SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),? FROM json_each(?) WHERE true
      ON CONFLICT(gid) DO UPDATE SET name=excluded.name,updated=excluded.updated
      WHERE excluded.updated>=imported_guides.updated`).bind(started,JSON.stringify(entries.slice(i,i+100))));
  }
  statements.push(db.prepare(`INSERT INTO settings(key,value) VALUES('group_import_at',?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CAST(excluded.value AS INTEGER)>=CAST(settings.value AS INTEGER)`).bind(String(started)));
  const added=entries.filter(([id])=>!previous.has(id)).length;
  const counts={total:groups.size,added,existing:groups.size-added};
  if(overnight){
    // A new-group request keeps its generated key. Existing-group edits and saved guides have none.
    const {results}=await db.prepare(`SELECT DISTINCT CAST(json_extract(payload,'$.gid') AS INTEGER) AS gid
      FROM requests WHERE status!='draft' AND json_type(payload,'$.key')='text' AND json_extract(payload,'$.gid')>0`).all();
    const portalGroups=new Set(results.map(group=>group.gid));
    const newlySeen=baseline?entries.filter(([id])=>!baseline.has(id)):[];
    const outsidePortal=newlySeen.filter(([id])=>!portalGroups.has(id)).map(([id,name])=>({id,name}));
    const report={...counts,checkedAt:started,baseline:baseline===null,newlySeen:newlySeen.length,outsidePortal};
    const saved={report,ids:[...new Set([...(baseline??[]),...groups.keys()])]};
    statements.push(db.prepare(`INSERT INTO settings(key,value) VALUES('overnight_groups',?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value
      WHERE json_extract(excluded.value,'$.report.checkedAt')>json_extract(settings.value,'$.report.checkedAt')`).bind(JSON.stringify(saved)));
  }
  await db.batch(statements);
  return overnight?lastOvernightCheck(db):counts;
}

export async function guideRevisions(db,gid) {
  const {results}=await db.prepare(`WITH verified AS (${verified})
    SELECT v.id,v.name,v.updated,r.payload FROM verified v JOIN requests r ON r.id=v.id
    WHERE v.gid=? ORDER BY v.updated DESC,v.sequence DESC`).bind(gid).all();
  return results.map(({id,name,updated,payload})=>{
    const saved=JSON.parse(payload);
    const labels=ids=>ids.map(cid=>saved.names?.[cid] || "Course "+cid);
    return {id,name,updated,added:labels(saved.diff.add),removed:labels(saved.diff.remove),
      courses:saved.verifiedCourses?.map(course=>course.name || "Course "+course.id) ?? labels([...saved.diff.keep,...saved.diff.add])};
  });
}

// One atomic insert also handles two managers saving the same existing group at once.
export async function recordExistingGuide(db,group,courses,userId) {
  const now=Date.now();
  const payload={gid:group.id,name:group.name,products:[],verifiedAt:now,verifiedCourses:courses,
    names:Object.fromEntries(courses.map(course=>[course.id,course.name])),
    diff:{add:[],remove:[],keep:courses.map(course=>course.id)}};
  await db.prepare(`INSERT INTO requests(id,name,status,payload,author,created)
    SELECT ?,?,'done',?,?,? WHERE NOT EXISTS (
      SELECT 1 FROM requests WHERE status='done' AND CAST(json_extract(payload,'$.gid') AS INTEGER)=?
    ) AND NOT EXISTS (SELECT 1 FROM imported_guides WHERE gid=?) AND NOT EXISTS (SELECT 1 FROM requests WHERE active IS NOT NULL AND
      (CAST(json_extract(payload,'$.gid') AS INTEGER)=? OR active=?))`)
    .bind(crypto.randomUUID(),group.name,JSON.stringify(payload),userId,now,group.id,group.id,group.id,
      normalize(group.name)).run();
}

