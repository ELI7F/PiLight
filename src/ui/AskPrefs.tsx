// Preferences ▸ AI Assistant: the service behind Ask PiLight, the prompt line in the toolbar (lib/ask.ts).
import { useState } from "react";
import type { Prefs } from "../lib/prefs";
import { AI_SERVICES, aiUrl, pickModel } from "../lib/ask";
import { api } from "../lib/api";
import { toast } from "../lib/store";
import { PopSelect } from "./fields";
import { t } from "../lib/i18n";

export function AskPrefs({ p, up }: { p: Prefs; up: (patch: Partial<Prefs>) => void }) {
  const [key, setKey] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null);
  const service = AI_SERVICES.find((s) => s.id === p.aiService);
  const url = aiUrl(p);
  const there = !!url && p.aiKeyFor === url;
  const pick = (aiService: string) => { setModels([]); setSaid(null); setKey(""); up({ aiService, aiModel: "" }); };
  const connect = async () => {
    if (busy || !url) return;
    setBusy(true);
    setSaid(null);
    const typed = key.trim();
    let aiKeyFor = p.aiKeyFor;
    try {
      if (typed) {
        if (!(await api.aiKey(url, typed))) toast(t("This computer can't store the key, so PiLight has it until you quit."));
        aiKeyFor = url;
        setKey("");
      }
      const list = await api.aiModels(url);
      const aiModel = pickModel(list, p.aiModel, service?.model);
      setModels(list);
      up({ aiModel, aiKeyFor });
      setSaid(list.length ? { text: aiModel ? t("Connected. Click OK to put the line in the toolbar.") : t("Connected. Choose a model, then click OK.") } : { text: t("Connected, but it has no models yet."), bad: true });
    } catch (e) {
      up({ aiKeyFor });
      setSaid({ text: String(e), bad: true });
    }
    setBusy(false);
  };
  const forget = async () => {
    await api.aiKey(url, "").catch(() => {});
    up({ aiKeyFor: "", aiModel: "" });
    setModels([]);
    setSaid(null);
  };
  const shown = models.length ? models : p.aiModel ? [p.aiModel] : [];
  return (
    <>
      <div className="muted-text">{t("A line in the toolbar: type what you'd like, and an AI service of your own does it on the open design. It can never start the laser.")}</div>
      <PopSelect
        label={t("AI service")}
        value={p.aiService}
        onChange={pick}
        options={[{ value: "", label: t("Off") }, ...AI_SERVICES.map((s) => ({ value: s.id, label: s.name, detail: s.own ? t("on this computer") : undefined })), { value: "other", label: t("Another service") }]}
      />
      {p.aiService === "other" && (
        <label className="field">
          <span className="field-label">{t("Address")}</span>
          <span className="field-input"><input type="text" spellCheck={false} placeholder="https://api.example.com/v1" title={t("For services that take OpenAI's chat format")} value={p.aiUrl} onChange={(e) => { setModels([]); setSaid(null); up({ aiUrl: e.target.value, aiModel: "" }); }} /></span>
        </label>
      )}
      {p.aiService && !service?.own && (
        <label className="field">
          <span className="field-label">{t("API key")}</span>
          <span className="field-input"><input type="password" autoComplete="new-password" maxLength={500} placeholder={there ? t("Key saved. Type a new one to change it.") : ""} value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") connect(); }} /></span>
        </label>
      )}
      {p.aiService && (
        <>
          <div className="row">
            <button className="btn small" disabled={busy || !url || (!!service?.keys && !there && !key.trim())} onClick={connect}>{busy && <span className="spinner" />}{t("Connect")}</button>
            {service?.keys && !there && <button className="link-btn" onClick={() => api.openUrl(service.keys)}>{t("Get a key…")}</button>}
            {there && <button className="link-btn" onClick={forget}>{t("Forget the key")}</button>}
          </div>
          {said && <div className={said.bad ? "warning" : "muted-text"}>{said.text}</div>}
          {shown.length > 0 && <PopSelect label={t("Model||of an AI service")} value={p.aiModel} options={shown.map((m) => ({ value: m, label: m }))} onChange={(aiModel) => up({ aiModel })} />}
          <div className="muted-text">
            {service?.own
              ? t("Your requests, and what it reads of your design, go to {name} on this computer. The model has to be able to use tools.", { name: service.name })
              : t("Your requests, and what it reads of your design, go to this service. It charges you for them, apart from any chat subscription.")}
          </div>
        </>
      )}
    </>
  );
}
