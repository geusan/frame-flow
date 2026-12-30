"use client";

import { useEffect, useRef, useState } from "react";
import { createSender, messageIssue, videoLinks } from "./chat";
import type { Director } from "./client";
import type { Header, Project, VideoLink } from "./story";
import { message } from "./use-project";

export function useSessions(api: Director) {
  const [items, setItems] = useState<Header[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void api
      .list(controller.signal)
      .then(setItems)
      .catch((e) => {
        if (!controller.signal.aborted) setError(message(e));
      });
    return () => controller.abort();
  }, [api]);
  return { items, error };
}

export function useChat(api: Director, project: Project | undefined, sent: (id: string) => Promise<void>) {
  const [send] = useState(() => createSender(api, () => crypto.randomUUID()));
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [attached, setAttached] = useState<string[]>([]);
  const [roles, setRoles] = useState<Record<string, VideoLink["role"]>>({});
  const [limit, setLimit] = useState(3);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const links = videoLinks(text, roles);
  const issue = messageIssue(links, files.length + attached.length);
  const canSend = !!(text.trim() || files.length || attached.length) && !busy && !issue;
  function add(filesToAdd: File[]) {
    if (filesToAdd.some((file) => !file.type.startsWith("video/") || file.size > 250 * 1024 * 1024)) {
      setError("250 MB 이하의 영상 파일을 선택해 주세요.");
      return;
    }
    setError("");
    setFiles((current) => [...new Set([...current, ...filesToAdd])]);
  }
  async function submit(alias: string) {
    if (lock.current || !canSend) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await send({
        ...(project
          ? { project_id: project.id, revision: project.revision }
          : { model_alias: alias, revision: 1 }),
        files,
        text: text.trim(),
        links,
        materials: attached,
        limit,
      });
      await sent(result.project_id);
      setText("");
      setFiles([]);
      setAttached([]);
      setRoles({});
    } catch (e) {
      setError(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return {
    text,
    setText,
    files,
    setFiles,
    add,
    attached,
    setAttached,
    links,
    setRoles,
    limit,
    setLimit,
    busy,
    error: issue || error,
    canSend,
    submit,
  };
}
