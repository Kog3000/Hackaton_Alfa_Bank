import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { api, download, readJsonFile } from "./api";
import ProcessGraph from "./components/ProcessGraph";
import StepPanel from "./components/StepPanel";
import { ContextForm, Metrics } from "./components/Summary";
import Variants from "./components/Variants";
import { decisionOf, draftFrom, signature, statusText, timeIsSet, type Draft } from "./status";
import { emptyScenario, type Evaluation, type Loaded, type Meta, type Override, type Scenario } from "./types";

interface Session {
  loaded: Loaded;
  scenario: Scenario;
  result: Evaluation;
  example: string;
  teaching: Scenario | null;
  /** Меняется при замене сценария целиком, чтобы формы перечитали значения. */
  revision: number;
}

type Drafts = Record<string, Draft>;
interface Notice { text: string; undo?: () => Promise<void> }

const HINT_KEY = "start-hint-closed";

/** Состояние подсказки запоминается в браузере. */
function StartHint() {
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(HINT_KEY) === "0"; } catch { return false; }
  });
  return (
    <details
      className="panel start"
      open={open}
      onToggle={event => {
        const next = event.currentTarget.open;
        setOpen(next);
        try { localStorage.setItem(HINT_KEY, next ? "0" : "1"); } catch { /* хранилище недоступно */ }
      }}
    >
      <summary>Как начать</summary>
      <ol>
        <li>Выберите пример или загрузите свой процесс в формате JSON.</li>
        <li>В блоке «Анализ» откройте этап с сигналом и примите рекомендацию или выберите технологию сами.</li>
        <li>Задайте новое время и допущение, затем сравните To-Be с As-Is и сохраните вариант.</li>
      </ol>
      <p>
        Не знаете формат? <a href="/sample-process.json" download>Скачать образец процесса (JSON)</a>,
        изменить его и загрузить обратно.
      </p>
    </details>
  );
}

/** Сколько сигналов показывать до «Показать все». */
const SIGNAL_LIMIT = 5;

const VERDICTS = { automate: "автоматизация", organize: "порядок работы", keep: "" };

export default function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [examples, setExamples] = useState<{ id: string; name: string }[]>([]);
  const [session, setSession] = useState<Session | null>(null);
  const [selected, setSelected] = useState("");
  const [variants, setVariants] = useState<Scenario[]>([]);
  const [drafts, setDrafts] = useState<Drafts>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [applied, setApplied] = useState("");
  const [busy, setBusy] = useState("");
  const [allSignals, setAllSignals] = useState(false);
  const processInput = useRef<HTMLInputElement>(null);
  const scenarioInput = useRef<HTMLInputElement>(null);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const graphSection = useRef<HTMLElement>(null);
  const method = useRef<HTMLDetailsElement>(null);
  const requestNumber = useRef(0);
  const variantNumber = useRef(0);
  const revision = useRef(0);

  const unsaved = Boolean(session?.scenario.step_overrides.length) || variants.length > 0 || Object.keys(drafts).length > 0;

  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  // Сообщение само исчезает, чтобы не закрывать экран; с «Отменить» — позже. Ошибки остаются.
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), notice.undo ? 20000 : 8000);
    return () => clearTimeout(timer);
  }, [notice]);

  const confirmLoss = () => !unsaved || window.confirm(
    "Загрузить другой процесс? Решения по этапам и сохранённые варианты будут потеряны. "
    + "Если сценарий нужен, сначала нажмите «Экспорт сценария».",
  );

  function showProcess(loaded: Loaded, result: Evaluation, example: string, teaching: Scenario | null) {
    const scenario = emptyScenario(loaded.process);
    setSession({ loaded, scenario, result, example, teaching, revision: ++revision.current });
    setSelected(loaded.process.steps[0].step_id);
    setApplied("");
    setVariants([]);
    setDrafts({});
    setAllSignals(false);
    variantNumber.current = 0;
    setError("");
    setNotice(null);
  }

  async function open(process: unknown, example = "", teaching: Scenario | null = null) {
    const ticket = ++requestNumber.current;
    const loaded = await api.load(process);
    const scenario = emptyScenario(loaded.process);
    const result = await api.evaluate(loaded.process, scenario);
    if (ticket !== requestNumber.current) return;
    showProcess(loaded, result, example, teaching);
  }

  async function openExample(id: string) {
    setBusy("process");
    try {
      const { process, scenario } = await api.example(id);
      await open(process, id, scenario);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function start() {
    setError("");
    try {
      const initial = await api.startup();
      setMeta(initial.meta);
      setExamples(initial.examples);
      showProcess(initial.loaded, initial.result, initial.example_id, initial.teaching);
    } catch (reason) {
      setError((reason as Error).message);
    }
  }

  useEffect(() => { start(); }, []);

  /** Принимает сценарий только после проверки сервером; возвращает текст ошибки. */
  async function apply(next: unknown, replace = false): Promise<string | null> {
    if (!session) return null;
    const ticket = ++requestNumber.current;
    try {
      const result = await api.evaluate(session.loaded.process, next);
      if (ticket !== requestNumber.current) return null;
      const nextRevision = replace ? ++revision.current : undefined;
      setSession(current => current && {
        ...current,
        scenario: next as Scenario,
        result,
        revision: nextRevision ?? current.revision,
      });
      setError("");
      setNotice(null);
      setApplied("");
      return null;
    } catch (reason) {
      return (reason as Error).message;
    }
  }

  /** Возврат к прежним решениям и черновикам. */
  function undoTo(scenario: Scenario, kept: Drafts) {
    return async () => {
      const result = await api.evaluate(session!.loaded.process, scenario);
      const nextRevision = ++revision.current;
      requestNumber.current++;
      setSession(current => current && { ...current, scenario, result, revision: nextRevision });
      setDrafts(kept);
      setApplied("");
      setError("");
      setNotice({ text: "Изменение отменено." });
    };
  }

  async function replace(next: unknown, message: string, nextDrafts: Drafts = {}) {
    if (!session) return;
    const undo = undoTo(session.scenario, drafts);
    const problem = await apply(next, true);
    if (problem) {
      setError(problem);
      return;
    }
    setDrafts(nextDrafts);
    setNotice({ text: message, undo });
  }

  async function pickFile(event: ChangeEvent<HTMLInputElement>, use: (value: unknown) => Promise<void>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setNotice(null);
    setError("");
    try {
      await use(await readJsonFile(file));
    } catch (reason) {
      setError((reason as Error).message);
    }
  }

  const header = (
    <header className="top">
      <div className="brand">
        <img src="/brand/logo.svg" alt="" width="62" height="62" />
        <h1>AI Process Architect</h1>
      </div>
      <div className="process-controls">
        <label>Пример
          <div className="select-wrapper">
            <select
              value={session?.example ?? ""}
              onChange={event => { if (confirmLoss()) openExample(event.target.value); }}
              disabled={!meta || busy === "process"}
            >
              <option value="" disabled>Загруженный файл</option>
              {examples.map(item => <option key={item.id} value={item.id}>{item.id} — {item.name}</option>)}
            </select>
            <span className="select-arrow" />
          </div>
        </label>
        {session && (
          <ContextForm
            key={`context-${session.revision}`}
            process={session.loaded.process}
            context={session.scenario.comparison_context ?? {}}
            onChange={context => apply({ ...session.scenario, comparison_context: context })}
          />
        )}
        <button type="button" className="primary" disabled={!meta || busy === "process"}
          onClick={() => { if (confirmLoss()) processInput.current?.click(); }}>
          {busy === "process" ? "Загрузка…" : "Загрузить процесс (JSON)"}
        </button>
        <input ref={processInput} id="process-file" type="file" accept=".json,application/json" hidden
          onChange={event => pickFile(event, async value => {
            setBusy("process");
            try { await open(value); } finally { setBusy(""); }
          })} />
      </div>
    </header>
  );

  const statusBar = (error || notice) && (
    <div className="status-bar">
      {error
        ? <p className="error" role="alert">{error}</p>
        : <p className="notice" role="status">{notice!.text}</p>}
      <div className="actions">
        {!error && notice?.undo && (
          <button type="button" onClick={() => notice.undo!().catch((reason: Error) => setError(reason.message))}>Отменить</button>
        )}
        <button type="button" onClick={() => { setError(""); setNotice(null); }}>Закрыть</button>
      </div>
    </div>
  );

  if (!session || !meta) {
    return (
      <main>
        {header}
        {error
          ? <div className="panel">
              <p className="error" role="alert">{error}</p>
              <div className="actions"><button type="button" onClick={start}>Повторить</button></div>
            </div>
          : <div className="skeleton" role="status"><span className="sr-only">Загрузка…</span></div>}
      </main>
    );
  }

  const { loaded, scenario, result, teaching } = session;
  const { process, analysis } = loaded;
  const index = Math.max(0, process.steps.findIndex(step => step.step_id === selected));
  const step = process.steps[index];
  const changeFor = (stepId: string) => scenario.step_overrides.find(item => item.step_id === stepId);
  const change = changeFor(step.step_id);
  const others = scenario.step_overrides.filter(item => item.step_id !== step.step_id);
  const proposals = analysis.steps.filter(item => item.verdict !== "keep");
  const untouched = proposals.filter(item => !changeFor(item.step_id) && !drafts[item.step_id]);
  const decided = proposals.filter(item => decisionOf(item, changeFor(item.step_id)) !== "open").length;
  const timed = proposals.filter(item => timeIsSet(changeFor(item.step_id))).length;
  const nextOpen = proposals.find(item => item.step_id !== step.step_id && !timeIsSet(changeFor(item.step_id)));
  const flagged = analysis.steps.map((item, position) => ({ item, position })).filter(({ item }) => item.signals.length > 0);
  const shownSignals = allSignals ? flagged : flagged.slice(0, SIGNAL_LIMIT);

  const smooth = () => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth") as ScrollBehavior;

  /** Выбор этапа ведёт к его панели: на телефоне и при прокрутке вверху она за экраном. */
  function pick(stepId: string) {
    setSelected(stepId);
    setApplied("");
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const heading = stepHeading.current;
      if (!heading) return;
      heading.focus({ preventScroll: true });
      const panel = heading.closest(".step-panel")!;
      panel.scrollTop = 0;
      const { top } = panel.getBoundingClientRect();
      if (window.matchMedia("(max-width: 900px)").matches || top > window.innerHeight * 0.5 || top < 0) {
        panel.scrollIntoView({ block: "start", behavior: smooth() });
      }
    }));
  }

  const forget = (stepId: string) => setDrafts(current => {
    const { [stepId]: _, ...rest } = current;
    return rest;
  });

  async function saveStep(override: Override) {
    const undo = undoTo(scenario, drafts);
    const problem = await apply({ ...scenario, step_overrides: [...others, override] });
    if (!problem) {
      forget(override.step_id);
      setApplied(override.step_id);
      setNotice({ text: `Этап ${index + 1}: изменения применены.`, undo });
    }
    return problem;
  }

  async function removeStep() {
    const undo = undoTo(scenario, drafts);
    const problem = await apply({ ...scenario, step_overrides: others });
    if (!problem) {
      forget(step.step_id);
      setNotice({ text: `Этап ${index + 1}: изменения убраны.`, undo });
    }
    return problem;
  }

  function acceptAll() {
    const added: Override[] = untouched.map(advice => ({
      step_id: advice.step_id,
      technology: advice.technology,
      rationale: advice.reason,
      human_control: advice.human_control || undefined,
    }));
    const kept = proposals.length - added.length;
    replace(
      { ...scenario, step_overrides: [...scenario.step_overrides, ...added] },
      `Принято предложений: ${added.length}.${kept ? ` Ваши правки по другим этапам (${kept}) не тронуты.` : ""}`
        + " Времена не изменены: задайте свои гипотезы по этапам.",
      drafts,
    );
  }

  function saveVariant() {
    const same = variants.find(item => signature(item) === signature(scenario));
    if (same) {
      setNotice({ text: `Такой вариант уже сохранён: ${same.name}.` });
      return;
    }
    const number = ++variantNumber.current;
    setVariants([...variants, { ...scenario, scenario_id: `variant-${number}`, name: `Вариант ${number}` }]);
    setNotice({ text: `Сохранён вариант ${number}. Он в таблице «Сравнение вариантов».` });
  }

  function deleteVariant(position: number) {
    const before = variants;
    setVariants(variants.filter((_, item) => item !== position));
    setNotice({ text: `${variants[position].name} удалён.`, undo: async () => { setVariants(before); setNotice(null); } });
  }

  async function saveReport() {
    setBusy("report");
    try {
      download(`${process.process_id}-report.md`, await api.report(process, scenario), "text/markdown");
      setError("");
      setNotice({ text: "Отчёт скачан." });
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy("");
    }
  }

  function showMethod() {
    const details = method.current!;
    details.open = true;
    details.querySelector("summary")!.focus({ preventScroll: true });
    details.scrollIntoView({ block: "start", behavior: smooth() });
  }

  return (
    <main className={statusBar ? "with-status" : undefined}>
      {header}
      <Metrics result={result} />

      <section className="analysis" aria-labelledby="analysis-title">
        <div className="analysis-head">
          <div>
            <h2 id="analysis-title">Анализ</h2>
            <p className="muted">{analysis.conclusion}</p>
          </div>
        </div>
        <nav className="analysis-nav" aria-label="Действия с анализом">
          <a href="#comparison" aria-current="location">Сравнение процессов</a>
          {teaching && (
            <button type="button" onClick={() => replace(teaching, "Загружен учебный сценарий организаторов. Это гипотезы.")}>
              Учебный сценарий
            </button>
          )}
          <button type="button" disabled={busy === "report"} onClick={saveReport}>
            {busy === "report" ? "Готовим отчёт…" : "Отчёт (Markdown)"}
          </button>
          <button type="button" onClick={() => download(`${process.process_id}-to-be.mmd`, result.mermaid, "text/plain")}>
            Схема Mermaid
          </button>
          <button type="button" onClick={() => scenarioInput.current?.click()}>
            Импорт сценария
          </button>
          <input ref={scenarioInput} id="scenario-file" type="file" accept=".json,application/json" hidden
            onChange={event => pickFile(event, value => replace(value, "Сценарий загружен."))} />
          <button type="button" onClick={() => download(`${process.process_id}-to-be.json`, JSON.stringify(scenario, null, 2), "application/json")}>
            Экспорт сценария
          </button>
        </nav>
      </section>

      <div className="workspace">
        <section className="comparison" id="comparison" aria-label={`Схема процесса: ${process.name}`} ref={graphSection}>
          <ProcessGraph loaded={loaded} result={result} selected={step.step_id} onSelect={pick} />
        </section>
        <StepPanel
          key={`${session.revision}-${step.step_id}`}
          step={step}
          number={index + 1}
          total={process.steps.length}
          advice={analysis.steps[index]}
          change={change}
          draft={drafts[step.step_id]}
          meta={meta}
          applied={applied === step.step_id}
          headingRef={stepHeading}
          onDraft={draft => {
            setApplied("");
            const clean = JSON.stringify(draft) === JSON.stringify(draftFrom(step, analysis.steps[index], change));
            if (clean) forget(step.step_id);
            else setDrafts(current => ({ ...current, [step.step_id]: draft }));
          }}
          onDiscard={() => forget(step.step_id)}
          onSave={saveStep}
          onRemove={removeStep}
          onStep={offset => pick(process.steps[index + offset].step_id)}
          onBack={() => graphSection.current?.scrollIntoView({ block: "start", behavior: smooth() })}
        />
      </div>

      <details className="panel analysis-details">
        <summary>Предложения и варианты сценария</summary>
        <p className="muted">Решение принято: {decided} из {proposals.length}. Время задано: {timed}.</p>
        {flagged.length > 0 && (
          <ul className="signals">
            {shownSignals.map(({ item, position }) => (
              <li key={item.step_id}>
                <button type="button" aria-pressed={item.step_id === step.step_id} onClick={() => pick(item.step_id)}>
                  <span className="signal-name">{position + 1}. {process.steps[position].name}</span>
                  <span className="signal-problem">{item.problem.toLowerCase()}</span>
                  <span className="signal-state">
                    {item.verdict !== "keep" && <span className={`tag ${item.verdict}`}>{VERDICTS[item.verdict]}</span>}
                    <span className="muted">{statusText(item, changeFor(item.step_id))}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="actions">
          {flagged.length > SIGNAL_LIMIT && (
            <button type="button" aria-expanded={allSignals} onClick={() => setAllSignals(!allSignals)}>
              {allSignals ? "Свернуть список" : `Показать все (${flagged.length})`}
            </button>
          )}
          {proposals.length > 0 && (
            <button type="button" disabled={untouched.length === 0} onClick={acceptAll}>Принять все предложения</button>
          )}
          {decided > 0 && nextOpen && (
            <button type="button" onClick={() => pick(nextOpen.step_id)}>Следующий этап без времени</button>
          )}
          <button type="button" onClick={saveVariant}>Сохранить вариант</button>
          <button type="button" disabled={!unsaved} onClick={() => replace(emptyScenario(process), "Сценарий сброшен к As-Is.")}>
            Сбросить сценарий
          </button>
          <button type="button" className="link" onClick={showMethod}>Как определяются сигналы</button>
        </div>
      </details>

      {variants.length > 0 && (
        <Variants
          process={process}
          context={scenario.comparison_context}
          current={scenario}
          asIs={result.as_is}
          variants={variants}
          onOpen={variant => replace(
            { ...variant, comparison_context: scenario.comparison_context },
            `Открыт ${variant.name.toLowerCase()}.`,
          )}
          onDelete={deleteVariant}
        />
      )}

      <StartHint />
      <details className="panel" ref={method}>
        <summary>Методика расчёта и пороги анализа</summary>
        <ul>
          <li>Активное время и ожидание — суммы по этапам; цикл равен их сумме.</li>
          <li>Часы в месяц = объём × активные минуты / 60. Стоимость = часы × ставка.</li>
          <li>Множитель всегда применяется к исходному As-Is. Доля ошибок в стоимость не добавляется.</li>
          <li>Долгое ожидание: от {analysis.thresholds.waiting_min} мин и от {analysis.thresholds.waiting_share * 100}% всего ожидания.</li>
          <li>
            Много активной работы: от {analysis.thresholds.processing_min} мин на экземпляр и
            от {analysis.thresholds.processing_share * 100}% всей активной работы.
          </li>
          <li>Высокая доля ошибок: от {analysis.thresholds.error_rate * 100}%.</li>
          <li>Экономия — условная валовая экономия труда, не ROI: внедрение и сопровождение не учтены.</li>
        </ul>
      </details>
      {statusBar}
    </main>
  );
}
