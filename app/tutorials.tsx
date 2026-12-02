import {CirclePlay, Clock3} from "lucide-react";
import {useEffect, useRef, useState} from "react";
import lessons from "./tutorial-lessons.json";
import type {PortalRole} from "./user-access";

type Lesson = { id: string, page: string, title: string, role: string, duration: number, narrated?: boolean, steps: { title: string, text: string, start?: number }[] };

function available(lesson: Lesson, role: PortalRole) {
  return lesson.role === "team" || role === "manager" || role === "admin";
}

function duration(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(Math.floor(seconds) % 60).padStart(2, "0");
}

function LessonList({heading, items, open}: {heading: string, items: Lesson[], open: (id: string) => void}) {
  if (!items.length) return null;
  return <section className="card tutorialList" aria-label={heading}>
    <h2>{heading}</h2>
    <ul>{items.map(lesson => <li key={lesson.id}>
      <button type="button" onClick={() => open(lesson.id)}>
        <span className="tutorialPlay"><CirclePlay aria-hidden="true" size={23}/></span>
        <span className="tutorialName"><strong>{lesson.page}</strong><small>{lesson.title}</small></span>
        <span className="tutorialTime"><Clock3 aria-hidden="true" size={14}/>{duration(lesson.duration)}</span>
      </button>
    </li>)}</ul>
  </section>;
}

function Walkthrough({lesson}: {lesson: Lesson}) {
  const [unavailable, setUnavailable] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  function playStep(start: number) {
    const video = player.current;
    if (!video) return;
    video.currentTime = start;
    void video.play().catch(() => video.focus());
  }
  useEffect(() => { heading.current?.focus({preventScroll:true}); }, []);
  const recorded = lesson.narrated !== undefined;
  const media = (ext: string) => "/tutorials/" + lesson.id + "." + ext + (recorded ? "?edition=jade-v4" : "");
  return <article className="card tutorialDetail">
    <h2 ref={heading} tabIndex={-1}>{lesson.title}</h2>
    <p className="tutorialMeta">{lesson.page} · {duration(lesson.duration)} · {recorded ? (lesson.narrated ? "Screen recording with Jade" : "Screen recording with English captions") : "Narrated walkthrough"}</p>
    <video ref={player} className="tutorialVideo" controls playsInline preload="metadata" poster={media("webp")}
      aria-label={lesson.title + ", walkthrough"} onError={() => setUnavailable(true)}>
      <source src={media("mp4")} type="video/mp4" onError={() => setUnavailable(true)}/>
      <track kind="captions" src={media("vtt")} srcLang="en" label="English" default={lesson.narrated === false}/>
      {recorded && <track kind="chapters" src={media("chapters.vtt")} srcLang="en" label="Steps"/>}
    </video>
    {unavailable && <p role="status">Video playback is unavailable. Read the steps below or <a href={media("mp4")}>open the video file</a>.</p>}
    {lesson.id === "new-guide" && <p className="fieldHelp">Team members and managers can create new groups. An administrator confirms course changes to existing groups.</p>}
    <details className="tutorialTranscript" open={unavailable || undefined}><summary>Steps and transcript</summary>
      <ol>{lesson.steps.map(step => <li key={step.title}>
        <strong>{step.title}</strong>{" "}
        {!unavailable && typeof step.start === "number" && <button type="button" className="stepTime" aria-label={"Play " + step.title + " at " + duration(step.start)} onClick={() => playStep(step.start ?? 0)}>{duration(step.start)}</button>}
        <p>{step.text}</p>
      </li>)}</ol>
    </details>
  </article>;
}

export function Tutorials({role, selected, open}: {role: PortalRole, selected: string | null, open: (id: string) => void}) {
  const visible = lessons.filter(lesson => available(lesson, role));
  const current = visible.find(lesson => lesson.id === selected);
  if (current) return <Walkthrough key={current.id} lesson={current}/>;
  return <div className="tutorialLibrary">
    <LessonList heading="Workspace" items={visible.filter(lesson => lesson.role === "team")} open={open}/>
    <LessonList heading="Management" items={visible.filter(lesson => lesson.role !== "team")} open={open}/>
  </div>;
}
