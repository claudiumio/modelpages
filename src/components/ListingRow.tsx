import { type Entry, isoDate, LIFECYCLE_LABELS } from "../lib/entry";
import { fmtCtx, fmtDateShort } from "../lib/format";
import MediaIcon, { type Medium } from "./MediaIcon";

const MEDIA: Medium[] = ["text", "image", "audio", "video"];

const labInitial = (lab: string) => lab.trim()[0]?.toUpperCase() ?? "#";

export function modalityWords(e: Entry): string {
  return `${e.name}: accepts ${e.inf.join(", ")}; produces ${e.out.join(", ")}`;
}

export default function ListingRow({ entry: e }: { entry: Entry }) {
  const released = isoDate(e.released);
  const rows = [
    ["Input", e.inf],
    ["Output", e.out],
  ] as const;

  return (
    <a className="listing" href={`/models/${e.slug}/`}>
      <div className="listing__initial" aria-hidden="true">
        {labInitial(e.lab)}
      </div>
      <div className="listing__main">
        <div className="name-row">
          <span className="model-name">{e.name}</span>
          <span className="dotline" aria-hidden="true" />
          {e.plans ? (
            <span className="subs">
              <b>{e.plans}</b> subscription{e.plans > 1 ? "s" : ""}
            </span>
          ) : (
            <span className="subs subs--none">no subscription</span>
          )}
        </div>
        <div className="meta">
          <span className="meta__lab">{e.lab}</span>
          <span className="meta__dot" aria-hidden="true" />
          <span className="meta__slug">{e.slug}</span>
          <span className="meta__dot" aria-hidden="true" />
          <span>{fmtCtx(e.ctx)}</span>
          {released && (
            <>
              <span className="meta__dot" aria-hidden="true" />
              <span>released {fmtDateShort(released)}</span>
            </>
          )}
          <span className="meta__dot" aria-hidden="true" />
          <span className={e.weights === "closed" ? "seal seal--closed" : "seal"}>
            {e.weights === "closed" ? "closed weights" : "open weights"}
          </span>
          {e.lifecycle && (
            <span className="seal seal--deprecated">
              {LIFECYCLE_LABELS[e.lifecycle.status]}
              {e.lifecycle.endsOn ? ` · ends ${fmtDateShort(e.lifecycle.endsOn)}` : ""}
            </span>
          )}
        </div>
        {e.prices.length ? (
          <div className="prices">
            {e.prices.slice(0, 3).map((p) => (
              <span className="p" key={p}>
                {p}
              </span>
            ))}
            {e.verified > 1 && <span className="p">{e.verified} plans read</span>}
          </div>
        ) : (
          <div className="prices prices--pending">
            {e.plans
              ? `${e.plans} plan${e.plans > 1 ? "s" : ""} mapped, price not read yet`
              : "no subscription serves it yet"}
          </div>
        )}
      </div>
      <div className="mx" aria-hidden="true">
        {rows.map(([label, list]) => (
          <div className="mx__row" key={label}>
            <span className="lab">{label === "Input" ? "IN" : "OUT"}</span>
            {MEDIA.map((m) => (
              <span className={list.includes(m) ? "cell on" : "cell off"} key={m}>
                <MediaIcon medium={m} size={12} />
              </span>
            ))}
          </div>
        ))}
      </div>
      <span className="visually-hidden">{modalityWords(e)}</span>
    </a>
  );
}
