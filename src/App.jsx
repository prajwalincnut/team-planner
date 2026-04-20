import { useState, useRef, useEffect, useCallback } from "react";
import { db } from "./firebase";
import { doc, getDoc, setDoc, onSnapshot } from "firebase/firestore";

const RECURRENCE = ["one-time", "daily", "weekly", "monthly"];
const RECURRENCE_LABELS = { "one-time": "Once", daily: "Daily", weekly: "Weekly", monthly: "Monthly" };
const RECURRENCE_COLORS = {
  "one-time": { bg: "#2C2C2A", text: "#D3D1C7" },
  daily:      { bg: "#0C447C", text: "#B5D4F4" },
  weekly:     { bg: "#3B6D11", text: "#C0DD97" },
  monthly:    { bg: "#854F0B", text: "#FAC775" },
};
const PRIORITY_COLORS = { High: "#A32D2D", Medium: "#854F0B", Low: "#0F6E56" };
const MEMBER_COLORS = ["#4a9eff","#e07b54","#9b6fe0","#4caf88","#e0c44a","#e05494","#54b8e0"];

const getDaysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
const DAY_NAMES = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];

function genId() { return Math.random().toString(36).slice(2, 9); }

function taskAppliesOnDay(task, dk) {
  const origin = task.dateKey;
  if (task.recurrence === "one-time") return origin === dk;
  if (dk < origin) return false;
  if (task.recurrence === "daily") return true;
  if (task.recurrence === "weekly") {
    const [y1,m1,d1] = origin.split("-").map(Number);
    const [y2,m2,d2] = dk.split("-").map(Number);
    const diff = Math.round((new Date(y2,m2-1,d2) - new Date(y1,m1-1,d1)) / 86400000);
    return diff % 7 === 0;
  }
  if (task.recurrence === "monthly") return origin.slice(8) === dk.slice(8);
  return false;
}

const DOC_REF = doc(db, "team-planner", "shared");

async function loadData() {
  try {
    const snap = await getDoc(DOC_REF);
    return snap.exists() ? snap.data() : { tasks: [], completions: {}, members: [] };
  } catch { return { tasks: [], completions: {}, members: [] }; }
}

async function saveData(data) {
  try { await setDoc(DOC_REF, data); } catch(e) { console.error("Save error", e); }
}

export default function TeamPlanner() {
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,"0")}-${String(today.getDate()).padStart(2,"0")}`;

  const [viewYear, setViewYear]     = useState(today.getFullYear());
  const [viewMonth, setViewMonth]   = useState(today.getMonth());
  const [tasks, setTasks]           = useState([]);
  const [completions, setCompletions] = useState({});
  const [members, setMembers]       = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [nameInput, setNameInput]   = useState("");
  const [addingTo, setAddingTo]     = useState(null);
  const [form, setForm]             = useState({ title: "", recurrence: "one-time", priority: "Medium", assignee: "" });
  const [loading, setLoading]       = useState(true);
  const [filterMember, setFilterMember] = useState("all");
  const scrollRef  = useRef(null);
  const inputRef   = useRef(null);
  const savingRef  = useRef(false);

  // Real-time listener — updates UI instantly when any team member changes data
  useEffect(() => {
    const unsub = onSnapshot(DOC_REF, (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        setTasks(data.tasks || []);
        setCompletions(data.completions || {});
        setMembers(data.members || []);
      }
      setLoading(false);
    }, () => setLoading(false));
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!loading && viewYear === today.getFullYear() && viewMonth === today.getMonth() && scrollRef.current) {
      const cols = scrollRef.current.querySelectorAll(".day-col");
      const idx = today.getDate() - 1;
      setTimeout(() => cols[idx]?.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" }), 100);
    }
  }, [loading, viewMonth, viewYear]);

  const joinTeam = async () => {
    const name = nameInput.trim();
    if (!name) return;
    const data = await loadData();
    const existing = (data.members || []).find(m => m.name.toLowerCase() === name.toLowerCase());
    let member;
    if (existing) {
      member = existing;
    } else {
      member = { id: genId(), name, color: MEMBER_COLORS[(data.members || []).length % MEMBER_COLORS.length] };
      data.members = [...(data.members || []), member];
      await saveData(data);
    }
    setCurrentUser(member);
    setForm(f => ({ ...f, assignee: member.name }));
  };

  const dateKey = (d) => `${viewYear}-${String(viewMonth+1).padStart(2,"0")}-${String(d).padStart(2,"0")}`;

  const getTasksForDay = (dk) => {
    const seen = new Set();
    let result = [];
    for (const t of tasks) {
      if (!seen.has(t.id) && taskAppliesOnDay(t, dk)) {
        seen.add(t.id);
        result.push(t);
      }
    }
    if (filterMember !== "all") result = result.filter(t => t.assignee === filterMember);
    return result;
  };

  const ck = (taskId, dk) => `${taskId}__${dk}`;

  const toggleDone = async (taskId, dk) => {
    if (savingRef.current) return;
    savingRef.current = true;
    try {
      const data = await loadData();
      const key = ck(taskId, dk);
      const newC = { ...(data.completions || {}) };
      if (newC[key]) { delete newC[key]; }
      else { newC[key] = { by: currentUser.name, at: new Date().toISOString() }; }
      data.completions = newC;
      await saveData(data);
    } finally { savingRef.current = false; }
  };

  const deleteTask = async (taskId) => {
    if (savingRef.current) return;
    savingRef.current = true;
    try {
      const data = await loadData();
      data.tasks = (data.tasks || []).filter(t => t.id !== taskId);
      const newC = { ...(data.completions || {}) };
      Object.keys(newC).forEach(k => { if (k.startsWith(taskId + "__")) delete newC[k]; });
      data.completions = newC;
      await saveData(data);
    } finally { savingRef.current = false; }
  };

  const openAdd = (dk) => {
    setAddingTo(dk);
    setForm({ title: "", recurrence: "one-time", priority: "Medium", assignee: currentUser?.name || "" });
    setTimeout(() => inputRef.current?.focus(), 60);
  };

  const submitAdd = async (dk) => {
    if (!form.title.trim() || savingRef.current) return;
    savingRef.current = true;
    try {
      const data = await loadData();
      const alreadyExists = (data.tasks || []).some(t =>
        t.title === form.title.trim() && t.dateKey === dk && t.recurrence === form.recurrence
      );
      if (!alreadyExists) {
        data.tasks = [...(data.tasks || []), {
          id: genId(), dateKey: dk,
          title: form.title.trim(),
          recurrence: form.recurrence,
          priority: form.priority,
          assignee: form.assignee,
          createdBy: currentUser?.name
        }];
        await saveData(data);
      }
      setAddingTo(null);
    } finally { savingRef.current = false; }
  };

  const prevMonth = () => { if (viewMonth === 0) { setViewMonth(11); setViewYear(y=>y-1); } else setViewMonth(m=>m-1); };
  const nextMonth = () => { if (viewMonth === 11) { setViewMonth(0); setViewYear(y=>y+1); } else setViewMonth(m=>m+1); };
  const getMember = (name) => members.find(m => m.name === name);

  if (loading) return (
    <div style={{ background: "#1a1a1a", minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: "#888", fontFamily: "sans-serif" }}>
      Loading team board...
    </div>
  );

  if (!currentUser) return (
    <div style={{ background: "#1a1a1a", minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "sans-serif" }}>
      <div style={{ background: "#242424", borderRadius: 16, border: "0.5px solid #333", padding: "36px 32px", minWidth: 320, textAlign: "center" }}>
        <div style={{ fontSize: 28, marginBottom: 6 }}>📋</div>
        <div style={{ fontSize: 18, fontWeight: 500, color: "#fff", marginBottom: 4 }}>Team Task Board</div>
        <div style={{ fontSize: 13, color: "#777", marginBottom: 24 }}>Enter your name to join the shared board</div>
        {members.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 11, color: "#666", marginBottom: 8, textAlign: "left" }}>Team members</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {members.map(m => (
                <span key={m.id} onClick={() => setNameInput(m.name)}
                  style={{ padding: "4px 10px", borderRadius: 20, background: m.color+"22", color: m.color, fontSize: 12, border: `0.5px solid ${m.color}44`, cursor: "pointer" }}>
                  {m.name}
                </span>
              ))}
            </div>
          </div>
        )}
        <input value={nameInput} onChange={e => setNameInput(e.target.value)}
          onKeyDown={e => e.key === "Enter" && joinTeam()}
          placeholder="Your name..."
          style={{ width: "100%", background: "#1e1e1e", border: "0.5px solid #444", borderRadius: 8, color: "#fff", padding: "10px 12px", fontSize: 14, marginBottom: 12, boxSizing: "border-box", outline: "none" }} />
        <button onClick={joinTeam}
          style={{ width: "100%", padding: "10px", borderRadius: 10, background: "#4a9eff", border: "none", color: "#fff", fontSize: 14, fontWeight: 500, cursor: "pointer" }}>
          Join Board
        </button>
        <div style={{ fontSize: 11, color: "#555", marginTop: 14 }}>Shared data is visible to all team members</div>
      </div>
    </div>
  );

  const daysInMonth = getDaysInMonth(viewYear, viewMonth);
  const pendingToday = tasks.filter(t => taskAppliesOnDay(t, todayKey) && !completions[ck(t.id, todayKey)]);

  return (
    <div style={{ fontFamily: "sans-serif", background: "#1a1a1a", minHeight: "100vh", color: "#e0e0e0" }}>
      <div style={{ padding: "12px 16px 10px", borderBottom: "0.5px solid #2a2a2a", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <button onClick={prevMonth} style={{ background: "none", border: "0.5px solid #444", color: "#ccc", borderRadius: 8, padding: "4px 12px", cursor: "pointer", fontSize: 16 }}>‹</button>
        <span style={{ fontSize: 16, fontWeight: 500, color: "#fff", minWidth: 140, textAlign: "center" }}>{MONTH_NAMES[viewMonth]} {viewYear}</span>
        <button onClick={nextMonth} style={{ background: "none", border: "0.5px solid #444", color: "#ccc", borderRadius: 8, padding: "4px 12px", cursor: "pointer", fontSize: 16 }}>›</button>
        <div style={{ display: "flex", gap: 6, marginLeft: 8, flexWrap: "wrap" }}>
          <button onClick={() => setFilterMember("all")} style={{ padding: "4px 10px", borderRadius: 20, fontSize: 11, cursor: "pointer", background: filterMember==="all" ? "#4a9eff22" : "none", border: filterMember==="all" ? "0.5px solid #4a9eff" : "0.5px solid #444", color: filterMember==="all" ? "#4a9eff" : "#888" }}>All</button>
          {members.map(m => (
            <button key={m.id} onClick={() => setFilterMember(filterMember===m.name ? "all" : m.name)}
              style={{ padding: "4px 10px", borderRadius: 20, fontSize: 11, cursor: "pointer", background: filterMember===m.name ? m.color+"22" : "none", border: filterMember===m.name ? `0.5px solid ${m.color}` : "0.5px solid #444", color: filterMember===m.name ? m.color : "#888" }}>
              {m.name}
            </button>
          ))}
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>
          {pendingToday.length > 0 && (
            <span style={{ fontSize: 11, padding: "3px 9px", borderRadius: 20, background: "#A32D2D22", color: "#e07b7b", border: "0.5px solid #A32D2D44" }}>{pendingToday.length} pending today</span>
          )}
          <div onClick={() => setCurrentUser(null)} title={`Signed in as ${currentUser.name} — click to switch`}
            style={{ width: 30, height: 30, borderRadius: "50%", background: currentUser.color+"33", border: `1.5px solid ${currentUser.color}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 500, color: currentUser.color, cursor: "pointer" }}>
            {currentUser.name.slice(0,2).toUpperCase()}
          </div>
        </div>
      </div>

      <div ref={scrollRef} style={{ display: "flex", overflowX: "auto", gap: 10, padding: "12px 12px 20px", alignItems: "flex-start" }}>
        {Array.from({ length: daysInMonth }, (_, i) => {
          const day = i + 1;
          const dk = dateKey(day);
          const isToday = dk === todayKey;
          const isPast = dk < todayKey;
          const dayName = DAY_NAMES[new Date(viewYear, viewMonth, day).getDay()];
          const dayTasks = getTasksForDay(dk);
          const pendingCount = dayTasks.filter(t => !completions[ck(t.id, dk)]).length;
          const isAdding = addingTo === dk;

          return (
            <div key={dk} className="day-col" style={{
              minWidth: 220, maxWidth: 240, flex: "0 0 220px",
              background: "#242424", borderRadius: 14,
              border: isToday ? "1.5px solid #4a9eff" : "0.5px solid #2e2e2e",
              padding: "12px 10px 10px",
              opacity: isPast && !isToday ? 0.7 : 1,
              display: "flex", flexDirection: "column", gap: 7
            }}>
              <div style={{ marginBottom: 2, display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                <div>
                  {isToday && <div style={{ fontSize: 11, fontWeight: 500, color: "#4a9eff", marginBottom: 2 }}>Today</div>}
                  <div style={{ display: "flex", alignItems: "baseline", gap: 5 }}>
                    <span style={{ fontSize: 20, fontWeight: 500, color: isToday ? "#4a9eff" : "#fff", lineHeight: 1.2 }}>{day}</span>
                    <span style={{ fontSize: 12, color: "#666" }}>{dayName}</span>
                  </div>
                </div>
                {pendingCount > 0 && <span style={{ fontSize: 10, padding: "2px 6px", borderRadius: 10, background: "#A32D2D33", color: "#e07b7b", marginTop: 2 }}>{pendingCount} left</span>}
              </div>

              {dayTasks.map(task => {
                const key = ck(task.id, dk);
                const doneInfo = completions[key];
                const done = !!doneInfo;
                const rc = RECURRENCE_COLORS[task.recurrence];
                const assigneeMember = getMember(task.assignee);
                const isOrigin = task.dateKey === dk;
                return (
                  <div key={task.id} style={{ background: done ? "#1e1e1e" : "#2e2e2e", borderRadius: 10, padding: "9px 10px", border: done ? "0.5px solid #2a2a2a" : "0.5px solid #3a3a3a", display: "flex", flexDirection: "column", gap: 5 }}>
                    <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                      <div onClick={() => toggleDone(task.id, dk)} style={{ width: 17, height: 17, borderRadius: "50%", border: done ? "none" : "1.5px solid #555", background: done ? "#4a9eff" : "none", cursor: "pointer", flexShrink: 0, marginTop: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
                        {done && <svg width="9" height="9" viewBox="0 0 10 10"><polyline points="1.5,5 4,7.5 8.5,2.5" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                      </div>
                      <span style={{ fontSize: 13, color: done ? "#555" : "#ddd", textDecoration: done ? "line-through" : "none", flex: 1, lineHeight: 1.4 }}>{task.title}</span>
                      {isOrigin && <button onClick={() => deleteTask(task.id)} style={{ background: "none", border: "none", color: "#444", cursor: "pointer", padding: 0, fontSize: 16, lineHeight: 1 }}>×</button>}
                    </div>
                    <div style={{ display: "flex", gap: 5, paddingLeft: 25, flexWrap: "wrap", alignItems: "center" }}>
                      <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 20, background: rc.bg, color: rc.text }}>{RECURRENCE_LABELS[task.recurrence]}</span>
                      <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 20, background: PRIORITY_COLORS[task.priority]+"22", color: PRIORITY_COLORS[task.priority], border: `0.5px solid ${PRIORITY_COLORS[task.priority]}44` }}>{task.priority}</span>
                      {assigneeMember && <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 20, background: assigneeMember.color+"22", color: assigneeMember.color }}>{task.assignee}</span>}
                    </div>
                    {done && doneInfo?.by && <div style={{ fontSize: 10, color: "#555", paddingLeft: 25 }}>✓ {doneInfo.by}</div>}
                  </div>
                );
              })}

              {isAdding ? (
                <div style={{ background: "#2a2a2a", borderRadius: 10, border: "0.5px solid #4a9eff44", padding: "10px" }}>
                  <input ref={inputRef} value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                    onKeyDown={e => { if (e.key === "Enter") submitAdd(dk); if (e.key === "Escape") setAddingTo(null); }}
                    placeholder="Task name..."
                    style={{ width: "100%", background: "#1e1e1e", border: "0.5px solid #444", borderRadius: 7, color: "#fff", padding: "7px 9px", fontSize: 13, marginBottom: 8, boxSizing: "border-box", outline: "none" }} />
                  <div style={{ fontSize: 11, color: "#666", marginBottom: 4 }}>Recurrence</div>
                  <div style={{ display: "flex", gap: 4, marginBottom: 8 }}>
                    {RECURRENCE.map(r => (
                      <button key={r} onClick={() => setForm(f => ({ ...f, recurrence: r }))} style={{ flex: 1, padding: "4px 2px", borderRadius: 7, fontSize: 10, fontWeight: 500, cursor: "pointer", border: form.recurrence===r ? `1px solid ${RECURRENCE_COLORS[r].text}` : "0.5px solid #444", background: form.recurrence===r ? RECURRENCE_COLORS[r].bg : "#1e1e1e", color: form.recurrence===r ? RECURRENCE_COLORS[r].text : "#888" }}>{RECURRENCE_LABELS[r]}</button>
                    ))}
                  </div>
                  <div style={{ fontSize: 11, color: "#666", marginBottom: 4 }}>Priority</div>
                  <div style={{ display: "flex", gap: 4, marginBottom: 8 }}>
                    {["High","Medium","Low"].map(p => (
                      <button key={p} onClick={() => setForm(f => ({ ...f, priority: p }))} style={{ flex: 1, padding: "4px 2px", borderRadius: 7, fontSize: 10, fontWeight: 500, cursor: "pointer", border: form.priority===p ? `1px solid ${PRIORITY_COLORS[p]}` : "0.5px solid #444", background: form.priority===p ? PRIORITY_COLORS[p]+"22" : "#1e1e1e", color: form.priority===p ? PRIORITY_COLORS[p] : "#888" }}>{p}</button>
                    ))}
                  </div>
                  <div style={{ fontSize: 11, color: "#666", marginBottom: 4 }}>Assign to</div>
                  <div style={{ display: "flex", gap: 4, marginBottom: 10, flexWrap: "wrap" }}>
                    {members.map(m => (
                      <button key={m.id} onClick={() => setForm(f => ({ ...f, assignee: f.assignee===m.name ? "" : m.name }))} style={{ padding: "3px 8px", borderRadius: 20, fontSize: 10, cursor: "pointer", background: form.assignee===m.name ? m.color+"33" : "#1e1e1e", border: form.assignee===m.name ? `1px solid ${m.color}` : "0.5px solid #444", color: form.assignee===m.name ? m.color : "#888" }}>{m.name}</button>
                    ))}
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button onClick={() => submitAdd(dk)} style={{ flex: 1, padding: "7px", borderRadius: 8, background: "#4a9eff", border: "none", color: "#fff", fontSize: 12, fontWeight: 500, cursor: "pointer" }}>Add</button>
                    <button onClick={() => setAddingTo(null)} style={{ flex: 1, padding: "7px", borderRadius: 8, background: "#2e2e2e", border: "0.5px solid #444", color: "#888", fontSize: 12, cursor: "pointer" }}>Cancel</button>
                  </div>
                </div>
              ) : (
                <button onClick={() => openAdd(dk)} style={{ background: "none", border: "0.5px dashed #333", color: "#555", borderRadius: 10, padding: "7px", cursor: "pointer", fontSize: 12, display: "flex", alignItems: "center", gap: 5, width: "100%" }}>
                  <span style={{ fontSize: 15 }}>+</span> Add task
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}