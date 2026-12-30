import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildFacets,
  CTX_STEPS,
  ctxLabel,
  type Entry,
  type Facets,
  MARKET_LABELS,
  type PrivacyFacet,
  TYPE_LABELS,
} from "../lib/entry";
import {
  applyFilters,
  EMPTY,
  type FilterState,
  isFiltered,
  parseParams,
  toggle,
  toParams,
  VIEWS,
} from "../lib/filter";
import { shortcutLabel } from "../lib/shortcut";
import {
  DEFAULT_SORT,
  parseSort,
  SORT_HINTS,
  SORT_LABELS,
  SORT_MODES,
  type SortMode,
  sortEntries,
  sortParam,
} from "../lib/sort";
import ListingRow from "./ListingRow";
import MediaIcon from "./MediaIcon";

export interface Counts {
  models: number;
  /** Listings the lab has announced an end for; hidden unless asked for. */
  deprecated: number;
  open: number;
  closed: number;
  plans: number;
  verified: number;
  withPlan: number;
  updated: string;
}

const MEDIA_LABELS: Record<string, string> = {
  text: "Text",
  image: "Images",
  video: "Video",
  audio: "Audio",
  pdf: "PDF",
};

const PRIVACY_LABELS: Record<PrivacyFacet, string> = {
  declared: "Declares training",
  ambiguous: "Ambiguous",
  not_declared: "Not declared",
};

const labInitial = (lab: string) => lab.trim()[0]?.toUpperCase() ?? "#";

function FacetRow(props: { label: string; count: number; checked: boolean; onChange: () => void }) {
  return (
    <label className="facet__row">
      <input type="checkbox" checked={props.checked} onChange={props.onChange} />
      <span className="facet__box" aria-hidden="true" />
      <span className="facet__name">{props.label}</span>
      <span className="facet__dots" aria-hidden="true" />
      <span className="facet__count">{props.count}</span>
    </label>
  );
}

export default function Directory({
  entries,
  counts,
  initialSort = DEFAULT_SORT,
}: {
  entries: Entry[];
  counts: Counts;
  initialSort?: SortMode;
}) {
  const [state, setState] = useState<FilterState>(EMPTY);
  const [limit, setLimit] = useState(40);
  const [sort, setSort] = useState<SortMode>(initialSort);
  const [sheet, setSheet] = useState(false);
  const [short, setShort] = useState(false);
  const [shortcut, setShortcut] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const rail = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const mobileButton = useRef<HTMLButtonElement>(null);
  const wasSheetOpen = useRef(false);
  const hydrated = useRef(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const parsed = parseParams(params);
    setState(parsed);
    setSort(parseSort(params.get("sort")));
    hydrated.current = true;
    setShortcut(shortcutLabel(navigator.platform || navigator.userAgent));
    const mq = window.matchMedia("(max-width: 900px)");
    setShort(mq.matches);
    const on = () => {
      setShort(mq.matches);
      if (!mq.matches) setSheet(false);
    };
    mq.addEventListener("change", on);
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        if (rail.current?.classList.contains("is-open")) return;
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      mq.removeEventListener("change", on);
      window.removeEventListener("keydown", key);
    };
  }, []);

  useEffect(() => {
    if (!hydrated.current) return;
    const params = toParams(state);
    const mode = sortParam(sort);
    if (mode) params.set("sort", mode);
    const qs = params.toString();
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
  }, [state, sort]);

  useEffect(() => {
    document.body.style.overflow = sheet ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [sheet]);

  useEffect(() => {
    if (!sheet) return;
    const background = document.querySelectorAll<HTMLElement>(
      ".skip, .slug, .masthead, .tabs, .listings, .thumb, .mobilebar, .foot",
    );
    for (const el of background) el.inert = true;
    return () => {
      for (const el of background) el.inert = false;
    };
  }, [sheet]);

  const closeSheet = useCallback(() => {
    setSheet(false);
  }, []);

  useEffect(() => {
    if (!sheet) return;
    wasSheetOpen.current = true;
    closeButton.current?.focus();
    const railEl = rail.current;
    const focusables = () =>
      railEl
        ? [
            ...railEl.querySelectorAll<HTMLElement>(
              'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ),
          ].filter((el) => el.getClientRects().length > 0)
        : [];
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeSheet();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!railEl?.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sheet, closeSheet]);

  useEffect(() => {
    if (sheet || !wasSheetOpen.current) return;
    wasSheetOpen.current = false;
    if (window.matchMedia("(max-width: 900px)").matches) mobileButton.current?.focus();
  }, [sheet]);

  // Every count the page prints describes what is still in service: buildFacets
  // leaves a deprecated model out, and the toggle only widens the list itself.
  const facets: Facets = useMemo(() => buildFacets(entries), [entries]);
  const found = useMemo(() => applyFilters(entries, state), [entries, state]);
  const shown = useMemo(() => sortEntries(found, sort), [found, sort]);

  const patch = (next: Partial<FilterState>) => {
    setState((s) => ({ ...s, ...next, view: null }));
    setLimit(40);
  };
  const toggleValue = <T,>(key: keyof FilterState, value: T) => {
    const current = state[key] as unknown as T[];
    patch({ [key]: toggle(current, value) } as unknown as Partial<FilterState>);
  };
  const clearAll = () => {
    setState(EMPTY);
    setLimit(40);
  };
  const showListings = () => {
    input.current?.blur();
    const listings = document.getElementById("listings");
    if (!listings) return;
    listings.scrollIntoView({ block: "start" });
    listings.focus({ preventScroll: true });
  };

  const activeChips: Array<{ key: string; label: string; remove: () => void }> = [];
  for (const m of state.media)
    activeChips.push({ key: `media-${m}`, label: m, remove: () => toggleValue("media", m) });
  for (const v of state.ctx)
    activeChips.push({
      key: `ctx-${v}`,
      label: ctxLabel(v),
      remove: () => toggleValue("ctx", v),
    });
  for (const m of state.market)
    activeChips.push({ key: `market-${m}`, label: MARKET_LABELS[m], remove: () => toggleValue("market", m) });
  for (const t of state.types)
    activeChips.push({ key: `type-${t}`, label: TYPE_LABELS[t], remove: () => toggleValue("types", t) });
  for (const p of state.privacy)
    activeChips.push({
      key: `privacy-${p}`,
      label: PRIVACY_LABELS[p],
      remove: () => toggleValue("privacy", p),
    });
  for (const l of state.labs)
    activeChips.push({ key: `lab-${l}`, label: l, remove: () => toggleValue("labs", l) });
  if (state.hasPlan)
    activeChips.push({
      key: "hasPlan",
      label: "has a subscription",
      remove: () => patch({ hasPlan: false }),
    });
  if (state.priced)
    activeChips.push({ key: "priced", label: "price verified", remove: () => patch({ priced: false }) });
  if (state.deprecated)
    activeChips.push({
      key: "deprecated",
      label: "deprecated included",
      remove: () => patch({ deprecated: false }),
    });
  if (state.weights !== "all")
    activeChips.push({
      key: "weights",
      label: `${state.weights} weights`,
      remove: () => patch({ weights: "all" }),
    });
  if (state.q) activeChips.push({ key: "q", label: `“${state.q}”`, remove: () => patch({ q: "" }) });

  const tabs = [
    { id: "all", label: "All models", count: counts.models },
    { id: "open", label: "Open weights", count: counts.open },
    { id: "closed", label: "Closed, plan only", count: counts.closed },
    { id: "image", label: "Reads images", count: facets.media.find(([k]) => k === "image")?.[1] ?? 0 },
    { id: "video", label: "Reads video", count: facets.media.find(([k]) => k === "video")?.[1] ?? 0 },
    { id: "audio", label: "Reads audio", count: facets.media.find(([k]) => k === "audio")?.[1] ?? 0 },
    { id: "ctx", label: ctxLabel(CTX_STEPS[0][0]), count: facets.ctx[0][1] },
    { id: "plans", label: "Has a subscription", count: counts.withPlan },
  ];

  const thumbLetters = [...new Set(found.map((e) => labInitial(e.lab)))].sort();
  const labsFor = (letter: string) => [
    ...new Set(entries.filter((e) => labInitial(e.lab) === letter).map((e) => e.lab)),
  ];
  const letterActive = (letter: string) => {
    const labs = labsFor(letter);
    return (
      labs.length > 0 &&
      labs.every((l) => state.labs.includes(l)) &&
      state.labs.every((l) => labs.includes(l))
    );
  };

  const showing = shown.slice(0, limit);
  const filtered = isFiltered(state);
  const sheetProps = sheet ? ({ role: "dialog", "aria-modal": true } as const) : {};

  return (
    <>
      <section className="masthead">
        <div className="masthead__top">
          <div>
            <p className="eyebrow">Directory No. 1 · Updated {counts.updated}</p>
            <h1 className="display">
              Find the model. <br />
              Then find who serves it.
            </h1>
            <p className="lede">
              Chinese and open-weight models, each one listed beside every subscription plan that serves it.
              Prices, quotas and privacy terms are printed as the vendor publishes them — translated into
              English where the vendor page is not in English — with the source and the day we checked.
            </p>
          </div>
          <aside className="notepad">
            <div className="notepad__rows">
              <div className="notepad__row">
                <span>Open weights</span>
                <span>{counts.open}</span>
              </div>
              <div className="notepad__row">
                <span>Closed, plan only</span>
                <span>{counts.closed}</span>
              </div>
              <div className="notepad__row">
                <span>Subscriptions tracked</span>
                <span>{counts.plans}</span>
              </div>
              <div className="notepad__row">
                <span>Verified line by line</span>
                <span>{counts.verified}</span>
              </div>
            </div>
            <div className="notepad__rule" />
            <p className="notepad__note">
              Every figure carries the URL it came from and the date it was read. Nothing is converted,
              averaged or estimated.
            </p>
            <a className="notepad__link" href="/sources/">
              Read how we verify →
            </a>
          </aside>
        </div>

        <search className="search" aria-label="Search models">
          <label className="visually-hidden" htmlFor="q">
            Search models
          </label>
          <svg
            width="22"
            height="22"
            viewBox="0 0 22 22"
            fill="none"
            aria-hidden="true"
            className="search__icon"
          >
            <circle cx="9.5" cy="9.5" r="6.5" stroke="currentColor" strokeWidth="2" />
            <path d="M14.5 14.5L20 20" stroke="currentColor" strokeWidth="2" />
          </svg>
          <input
            className="search__field"
            id="q"
            ref={input}
            type="search"
            autoComplete="off"
            value={state.q}
            onChange={(e) => {
              setState((s) => ({ ...s, q: e.target.value, view: null }));
              setLimit(40);
            }}
            placeholder={
              short ? "Search models" : "Search a model, a lab or a plan — “glm”, “kimi k2”, “coding”"
            }
          />
          <div className="search__hint">
            <kbd>{shortcut}</kbd>
          </div>
          <button className="search__go" type="button" onClick={showListings}>
            Search
          </button>
        </search>
      </section>

      <fieldset className="tabs" aria-label="Quick views">
        <legend className="visually-hidden">Quick views</legend>
        {tabs.map((t) => (
          <button
            key={t.id}
            className="tab"
            type="button"
            aria-pressed={state.view === t.id}
            onClick={() => {
              setState({ ...EMPTY, ...VIEWS[t.id], view: t.id });
              setLimit(40);
            }}
          >
            {t.label} <b>{t.count}</b>
          </button>
        ))}
      </fieldset>

      <div className="workspace">
        {sheet && (
          <button
            className="sheet-backdrop"
            type="button"
            aria-label="Close filters"
            tabIndex={-1}
            onClick={closeSheet}
          />
        )}
        <aside
          ref={rail}
          className={sheet ? "rail is-open" : "rail"}
          id="rail"
          aria-label="Filters"
          {...sheetProps}
        >
          <div className="rail__head">
            <span className="rail__title">Filter</span>
            <button className="rail__clear" type="button" onClick={clearAll}>
              Clear all
            </button>
            <button
              ref={closeButton}
              className="sheet-close"
              type="button"
              aria-label="Close filters"
              onClick={closeSheet}
            >
              Filter <span aria-hidden="true">✕</span>
            </button>
          </div>

          <div className="facet">
            <div className="facet__label">Laboratory</div>
            {facets.labs.map(([lab, n]) => (
              <FacetRow
                key={lab}
                label={lab}
                count={n}
                checked={state.labs.includes(lab)}
                onChange={() => toggleValue("labs", lab)}
              />
            ))}
          </div>

          <div className="facet">
            <div className="facet__label">Weights</div>
            <fieldset className="seg" aria-label="Weights">
              {(["all", "open", "closed"] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  aria-pressed={state.weights === w}
                  onClick={() => patch({ weights: w })}
                >
                  {w === "all" ? "All" : w === "open" ? "Open" : "Closed"}
                </button>
              ))}
            </fieldset>
          </div>

          <div className="facet">
            <div className="facet__label">Reads</div>
            {facets.media.map(([k, n]) => (
              <FacetRow
                key={k}
                label={MEDIA_LABELS[k] ?? k}
                count={n}
                checked={state.media.includes(k)}
                onChange={() => toggleValue("media", k)}
              />
            ))}
          </div>

          <div className="facet">
            <div className="facet__label">Context window</div>
            {CTX_STEPS.map(([value, label]) => {
              const n = facets.ctx.find(([v]) => v === value)?.[1] ?? 0;
              return (
                <FacetRow
                  key={value}
                  label={label}
                  count={n}
                  checked={state.ctx.includes(value)}
                  onChange={() => toggleValue("ctx", value)}
                />
              );
            })}
          </div>

          <div className="facet">
            <div className="facet__label">Market of the plan</div>
            {facets.market.map(([m, n]) => (
              <FacetRow
                key={m}
                label={MARKET_LABELS[m]}
                count={n}
                checked={state.market.includes(m)}
                onChange={() => toggleValue("market", m)}
              />
            ))}
          </div>

          <div className="facet">
            <div className="facet__label">Kind of plan</div>
            {facets.types.map(([t, n]) => (
              <FacetRow
                key={t}
                label={TYPE_LABELS[t]}
                count={n}
                checked={state.types.includes(t)}
                onChange={() => toggleValue("types", t)}
              />
            ))}
          </div>

          <div className="facet">
            <div className="facet__label">Privacy disclosure</div>
            {facets.privacy.map(([p, n]) => (
              <FacetRow
                key={p}
                label={PRIVACY_LABELS[p]}
                count={n}
                checked={state.privacy.includes(p)}
                onChange={() => toggleValue("privacy", p)}
              />
            ))}
            <p className="facet__note">
              Silence is listed as silence. A vendor that says nothing is never shown as a no.
            </p>
          </div>

          <div className="facet">
            <FacetRow
              label="Price verified"
              count={facets.priced}
              checked={state.priced}
              onChange={() => patch({ priced: !state.priced })}
            />
          </div>

          <div className="facet">
            <div className="facet__label">Lifecycle</div>
            <FacetRow
              label="Show deprecated"
              count={counts.deprecated}
              checked={state.deprecated}
              onChange={() => patch({ deprecated: !state.deprecated })}
            />
            <p className="facet__note">
              Models the lab has retired, or announced it will. Their pages stay up with the notice; the
              directory leaves them out of every count until you ask for them.
            </p>
          </div>
          <div className="facet sheet-apply">
            <button className="btn" type="button" onClick={closeSheet}>
              Show {found.length} {found.length === 1 ? "model" : "models"}
            </button>
          </div>
        </aside>

        <section className="listings" id="listings" tabIndex={-1}>
          <div className="lhead">
            <div className="lhead__count">
              <span aria-live="polite">
                {found.length}{" "}
                {filtered
                  ? found.length === 1
                    ? "model matches these filters"
                    : "models match these filters"
                  : found.length === 1
                    ? "model in the directory"
                    : "models in the directory"}
              </span>
              <small>
                {filtered
                  ? state.deprecated
                    ? `of ${counts.models} in service · ${counts.deprecated} deprecated included`
                    : `of ${counts.models} in service`
                  : state.deprecated
                    ? `${counts.withPlan} have a subscription · ${counts.deprecated} deprecated included`
                    : `${counts.withPlan} have a subscription · ${counts.deprecated} deprecated kept out`}
                {" · filters run in your browser"}
              </small>
            </div>
            <div className="lhead__tools">
              <div className="legend">
                <span className="cell on legend__cell" aria-hidden="true">
                  <MediaIcon medium="text" size={11} />
                </span>
                <span>takes this media</span>
                <span className="cell off legend__cell legend__cell--gap" aria-hidden="true">
                  <MediaIcon medium="text" size={11} />
                </span>
                <span>does not</span>
              </div>
              <span className="sortlabel" aria-hidden="true">
                Sort
              </span>
              <fieldset className="seg sortseg" aria-label="Sort models">
                <legend className="visually-hidden">Sort models</legend>
                {SORT_MODES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    title={SORT_HINTS[m]}
                    aria-pressed={sort === m}
                    onClick={() => {
                      setSort(m);
                      setLimit(40);
                    }}
                  >
                    {SORT_LABELS[m]}
                  </button>
                ))}
              </fieldset>
            </div>
          </div>

          {activeChips.length > 0 && (
            <div className="chips">
              {activeChips.map((c) => (
                <button className="chip" type="button" key={c.key} onClick={c.remove}>
                  {c.label} <span aria-hidden="true">✕</span>
                </button>
              ))}
            </div>
          )}

          {found.length === 0 ? (
            <div className="empty">
              <h2>No listing answers to that.</h2>
              <p>
                Nothing in the directory matches this combination of filters. Widen one of them, or tell us
                which model is missing — a listing only appears once a vendor sells it on a plan.
              </p>
              {!state.deprecated && counts.deprecated > 0 && (
                <p>
                  {counts.deprecated} deprecated {counts.deprecated === 1 ? "model is" : "models are"} kept
                  out of this view; the Lifecycle filter brings them back.
                </p>
              )}
              <div className="empty__actions">
                <button className="btn" type="button" onClick={clearAll}>
                  Clear all filters
                </button>
                <a
                  className="btn btn--ghost"
                  href="mailto:hello@aeglelabs.dev?subject=ModelPages%20listing%20request"
                >
                  Request a model
                </a>
              </div>
            </div>
          ) : (
            <>
              {showing.map((e) => (
                <ListingRow entry={e} key={e.slug} />
              ))}
              {found.length > showing.length && (
                <div className="more">
                  <button className="btn btn--ghost" type="button" onClick={() => setLimit(limit + 40)}>
                    Show {found.length - showing.length} more listings
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        <nav className="thumb" aria-label="Jump to a lab">
          {thumbLetters.map((l) => (
            <a
              key={l}
              href={`#${l}`}
              aria-current={letterActive(l) ? "true" : undefined}
              onClick={(e) => {
                e.preventDefault();
                patch({ labs: labsFor(l) });
              }}
            >
              {l}
            </a>
          ))}
        </nav>
      </div>

      <div className="mobilebar">
        <button
          ref={mobileButton}
          className="mobilebar__btn"
          type="button"
          aria-expanded={sheet}
          aria-controls="rail"
          aria-haspopup="dialog"
          onClick={() => setSheet(true)}
        >
          Filters {activeChips.length > 0 && <span>({activeChips.length})</span>}
        </button>
      </div>
    </>
  );
}
