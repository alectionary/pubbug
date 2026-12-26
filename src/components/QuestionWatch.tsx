"use client";
import { Bell, Check } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { fetchCommunity } from "@/lib/client-cache";
import type { CommunityFeed } from "@/lib/community";
import { truncateText } from "@/lib/seo";
import {
  followQuestion, markQuestionRead, questionActivity, questionWatchKey,
  readQuestionWatches, replyByline, replySummary, saveQuestionWatches, unfollowQuestion,
  type QuestionFollow, type QuestionUpdate,
} from "@/lib/domain/question-watch";
import styles from "./QuestionWatch.module.css";

function subscribe(sync: () => void) {
  function changed(event: StorageEvent) {
    if (!event.key || event.key === questionWatchKey) sync();
  }
  window.addEventListener(questionWatchKey, sync);
  window.addEventListener("storage", changed);
  return () => {
    window.removeEventListener(questionWatchKey, sync);
    window.removeEventListener("storage", changed);
  };
}

const initial = () => undefined;

export function QuestionWatch({ number, showFeed = true }: { number: number; showFeed?: boolean }) {
  const following = useSyncExternalStore<number | undefined>(subscribe,
    () => readQuestionWatches()?.find(row => row.number === number)?.since ?? 0, initial);
  const [confirm, setConfirm] = useState(0);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(false);
  function toggle() {
    if (following && confirm !== following) {
      setConfirm(following);
      return;
    }
    const success = saveQuestionWatches(rows => following
      ? unfollowQuestion(rows, number, following)
      : followQuestion(rows, number, Date.now()));
    setError(!success);
    setSaved(success && !following);
    setConfirm(0);
  }
  const removing = Boolean(following) && confirm === following;
  return <>
    <button className={styles.toggle} type="button" disabled={following === undefined}
      aria-pressed={Boolean(following)} onClick={toggle}
      title={following ? "Stop following replies to #" + number : "See new replies to #" + number + " in this browser"}>
      {following ? <Check size={15} aria-hidden="true"/> : <Bell size={15} aria-hidden="true"/>}
      {removing ? "Unfollow replies" : following ? "Following replies" : "Follow replies"}
    </button>
    {removing ? <button className={styles.toggle} type="button" onClick={() => setConfirm(0)}>Cancel</button> : null}
    {saved && following && !removing ? <span role="status" className={styles.note}>
      Saved in this browser · <a href="/me#questions">See replies</a>
      {showFeed && <> · <a href={"/records/" + number + "/feed.xml"}>RSS</a></>}
    </span> : null}
    {error && <span role="alert" className={styles.note}>Couldn’t save changes. Check browser storage.</span>}
  </>;
}

function Update({ update }: { update: QuestionUpdate }) {
  const { post, date, author, question, unread } = update;
  const thread = "/records/" + question;
  return <li className={styles.reply}>
    <div className={styles.meta}>
      <strong>{unread ? "New " : "Read "}{author ? "author response (self-declared)" : "reply"}</strong>
      <span>{replyByline(post)}</span>
      <time dateTime={new Date(date).toISOString()}>{new Date(date).toLocaleDateString("en-GB", {
        day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
      })}</time>
    </div>
    <a href={thread + "#comment-" + post.number}>{truncateText(post.comment.body, 180) || "Read reply #" + post.number}</a>
    <div className={styles.note}>
      <a href={thread}>Discussion #{question}</a> · <a href={"/records/" + post.number}>Reply #{post.number}</a>
    </div>
  </li>;
}

export function QuestionUpdates() {
  const [rows, setRows] = useState<QuestionFollow[] | null>();
  const [checkedAt, setCheckedAt] = useState(0);
  const [data, setData] = useState<CommunityFeed | null>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const sync = () => setRows(readQuestionWatches());
    sync();
    return subscribe(sync);
  }, []);
  useEffect(() => {
    if (!rows?.length) return;
    let active = true;
    const refresh = async () => {
      const feed = await fetchCommunity(true);
      if (active) {
        setCheckedAt(Date.now());
        setData(feed && Array.isArray(feed.comments) ? feed : null);
      }
    };
    const load = () => { if (!document.hidden) void refresh(); };
    void refresh();
    window.addEventListener("focus", load);
    window.addEventListener("pageshow", load);
    document.addEventListener("visibilitychange", load);
    return () => {
      active = false;
      window.removeEventListener("focus", load);
      window.removeEventListener("pageshow", load);
      document.removeEventListener("visibilitychange", load);
    };
  }, [rows]);
  const { posts, updates } = questionActivity(rows ?? [], data?.comments ?? [], checkedAt);
  const unread = updates.filter(item => item.unread);
  const read = updates.filter(item => !item.unread);
  const missing = data && rows?.some(row => !posts.has(row.number));
  return <section id="questions" aria-labelledby="questions-title" className={styles.section}>
    <h2 id="questions-title">Followed questions</h2>
    {rows === null ? <p role="alert">Couldn’t read this browser’s saved questions. Check browser storage.</p>
      : rows === undefined ? null
      : rows.length === 0 ? <p>Choose <strong>Follow replies</strong> in a <a href="/discussions">public discussion</a> to see new replies in this browser.</p>
      : <>
        <p>Saved in this browser only. We check for public replies when you return.</p>
        {data === undefined ? <p role="status">Checking for replies…</p>
          : data === null ? <p role="alert">Couldn’t check for replies. <button type="button" className={styles.toggle} onClick={() => {
            setData(undefined);
            setRows(readQuestionWatches());
          }}>Try again</button></p>
          : unread.length ? <>
            <div className={styles.actions}>
              <strong role="status">{replySummary(unread)}</strong>
              <button type="button" onClick={() => setError(!saveQuestionWatches(current => markQuestionRead(current, unread)))}>
                Mark these replies as read
              </button>
            </div>
            <ul className={styles.list}>{unread.map(update => <Update key={update.post.number} update={update}/>)}</ul>
          </> : !missing && <p role="status">No new replies to your followed questions.</p>}
        {error && <p role="alert">Couldn’t save read status. Check browser storage.</p>}
        {read.length > 0 && <details>
          <summary>Read replies ({read.length})</summary>
          <ul className={styles.list}>{read.map(update => <Update key={update.post.number} update={update}/>)}</ul>
        </details>}
        <ul className={styles.list} aria-label="Questions you follow">
          {rows.map(row => {
            const post = posts.get(row.number);
            return <li key={row.number} className={styles.follow}>
              {post ? <a href={"/records/" + row.number}>#{row.number} · {truncateText(post.comment.body, 155)}</a>
                : <span>#{row.number}{data ? " · Not in the current public list" : ""}</span>}
              <QuestionWatch number={row.number}/>
              {post && <a href={"/records/" + row.number + "/feed.xml"} aria-label={"RSS for discussion #" + row.number}>RSS</a>}
            </li>;
          })}
        </ul>
      </>}
  </section>;
}
