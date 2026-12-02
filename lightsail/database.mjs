import {DatabaseSync} from "node:sqlite";
import {readdirSync,readFileSync,mkdirSync} from "node:fs";
import {isAbsolute,join} from "node:path";

export function openDatabase(dataDir) {
  if(!dataDir||!isAbsolute(dataDir))throw Error("Set PORTAL_DATA_DIR to an absolute persistent data directory.");
  mkdirSync(dataDir,{recursive:true,mode:0o700});
  const sqlite=new DatabaseSync(join(dataDir,"training-access.sqlite"));
  try {
    sqlite.exec("PRAGMA busy_timeout=10000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
    sqlite.exec("BEGIN IMMEDIATE");
    sqlite.exec("CREATE TABLE IF NOT EXISTS portal_migrations(name TEXT PRIMARY KEY)");
    const migrations=new URL("../drizzle/",import.meta.url);
    for(const name of readdirSync(migrations).filter(file=>file.endsWith(".sql")).sort()){
      if(sqlite.prepare("SELECT 1 FROM portal_migrations WHERE name=?").get(name))continue;
      sqlite.exec(readFileSync(new URL(name,migrations),"utf8"));
      sqlite.prepare("INSERT INTO portal_migrations VALUES (?)").run(name);
    }
    sqlite.exec("COMMIT");
  } catch(error){sqlite.close();throw error;}
  return {
    prepare(query){
      const statement=sqlite.prepare(query);
      function bind(...params){return {
        bind,first:()=>statement.get(...params)??null,
        all:()=>({results:statement.all(...params)}),run:()=>({meta:statement.run(...params)})
      };}
      return bind();
    },
    batch(statements){
      sqlite.exec("BEGIN IMMEDIATE");
      try{const results=statements.map(statement=>statement.run());sqlite.exec("COMMIT");return results;}
      catch(error){sqlite.exec("ROLLBACK");throw error;}
    },
    close:()=>sqlite.close()
  };
}
