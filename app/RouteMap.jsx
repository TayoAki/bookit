import { useCallback, useMemo, useState } from "react";
import * as I from "lucide-react";
import { place, townIn } from "./areas";
import { codeOf, crewLook, crewRoute, dayRuns, drawRoute } from "./placing";
import "./routemap.css";
const dashes = [undefined, "20 9", "1 10", "14 9 1 9"];
// The mark of a stop: circle, square, diamond or hexagon, of about the same size.
function Shape({ shape, x, y, r, ...more }) {
  if (!shape) return <circle cx={x} cy={y} r={r} {...more} />;
  const s = r * 0.92;
  if (shape === 1)
    return (
      <rect
        x={x - s}
        y={y - s}
        width={2 * s}
        height={2 * s}
        rx={r * 0.25}
        {...more}
      />
    );
  const n = shape === 2 ? 4 : 6,
    far = r * (n === 4 ? 1.24 : 1.08);
  return (
    <polygon
      strokeLinejoin="round"
      points={Array.from({ length: n }, (_, i) => {
        const turn = (i / n) * 2 * Math.PI - (n === 4 ? Math.PI / 2 : 0);
        return [x + far * Math.cos(turn), y + far * Math.sin(turn)]
          .map((v) => v.toFixed(1))
          .join();
      }).join(" ")}
      {...more}
    />
  );
}
const path = (points) =>
  "M" + points.map((p) => p.x.toFixed(1) + " " + p.y.toFixed(1)).join("L");
const orderIn = (v) => {
  const code = codeOf(v.o),
    town = townIn(place(v.o));
  return (
    v.kind.toLowerCase() +
    " order #" +
    v.o.id +
    (code || town ? " in " + [town, code].filter(Boolean).join(" ") : "")
  );
};
// Where the day's stops are: a quiet drawing by postal codes, without a map service, so that
// no address leaves Relay. The card is not there when fewer than two places are known.
// `runs` is what dayRuns gives, or a part of it when only one crew is shown, or with an order
// that staff are still changing. Without it the card works the day out itself.
export default function RouteMap({ d, day, runs: given }) {
  const [width, measure] = useState(340),
    runs = useMemo(() => given || dayRuns(d, day), [given, d, day]),
    drawing = useMemo(
      () =>
        drawRoute({
          runs,
          width,
          start: d.route?.start || null,
          unit: d.workspace?.postal?.unit,
        }),
      [runs, width, d],
    ),
    // Made for the width there is, so that the numbers are as large in a narrow card.
    fit = useCallback((box) => {
      const seen = new ResizeObserver(([{ contentRect }]) =>
        measure(Math.max(220, Math.round(contentRect.width))),
      );
      seen.observe(box);
      return () => seen.disconnect();
    }, []);
  if (!drawing) return null;
  const { r, start, scale, lost } = drawing,
    look = (id) => crewLook(d.settings, id),
    paint = (id) => look(id)?.color ?? "none",
    most = matchMedia("(pointer: coarse)").matches ? 4 : 10,
    links = runs
      .filter((v) => v.id || runs.length === 1)
      .map((v) => ({ ...v, link: crewRoute(d, day, v.run.stops, most) }))
      .filter((v) => v.link.count),
    // Google Maps takes only so many stops, fewer on a phone.
    part = ({ count, all }) =>
      count < all && ", next " + count + (count === 1 ? " stop" : " stops");
  return (
    <article className="routeMap">
      <div className="routeHead">
        <h2>Route preview</h2>
        <span className="routePill" data-crew="none">
          Illustrative map
        </span>
      </div>
      <div className="routeDrawing" ref={fit}>
        <svg
          viewBox={`0 0 ${drawing.width} ${drawing.height}`}
          aria-hidden="true"
        >
          {drawing.spots.map((v, i) => (
            <circle key={i} className="spot" cx={v.x} cy={v.y} r={v.size} />
          ))}
          <Grid {...drawing} />
          {drawing.spots.map((v, i) => (
            <circle key={i} className="middle" cx={v.x} cy={v.y} r="2.5" />
          ))}
          {["casing", "ink"].map((layer) =>
            drawing.lines.map(({ id, points }) => (
              <path
                key={layer + id}
                className={"way " + layer}
                data-crew={paint(id)}
                d={path(points)}
                strokeDasharray={
                  layer === "ink" ? dashes[look(id)?.dash] : undefined
                }
              />
            )),
          )}
          {drawing.spots.map(
            (v, i) =>
              v.label && (
                <text
                  key={i}
                  className="name"
                  x={v.label.x + v.label.w / 2}
                  y={v.label.y + 10}
                  textAnchor="middle"
                >
                  {v.text}
                </text>
              ),
          )}
          {drawing.towns.map((v) => (
            <text
              key={v.text}
              className="town"
              x={v.x}
              y={v.y}
              textAnchor="middle"
            >
              {v.text}
            </text>
          ))}
          {start && (
            <g>
              <title>Where the crews start</title>
              <circle className="home" cx={start.x} cy={start.y} r={r - 1} />
              <I.Store
                className="homeIcon"
                x={start.x - 7.5}
                y={start.y - 7.5}
                size={15}
              />
            </g>
          )}
          {drawing.marks.map(({ v, id, n, x, y }) => (
            <g key={v.key} data-crew={paint(id)}>
              <title>{(look(id) ? n + ": " : "") + orderIn(v)}</title>
              {look(id) ? (
                <>
                  <Shape
                    className="mark"
                    shape={look(id).shape}
                    {...{ x, y, r }}
                  />
                  <text className="number" x={x} y={y + 4}>
                    {n}
                  </text>
                </>
              ) : (
                <circle className="open" cx={x} cy={y} r={r * 0.62} />
              )}
            </g>
          ))}
        </svg>
      </div>
      {runs.some((v) => v.name) && (
        <ul>
          {runs.map((v) => {
            const key = (
                <svg width="24" height="12" aria-hidden="true">
                  {look(v.id) ? (
                    <>
                      <path
                        className="ink"
                        d="M1.5 6h21"
                        style={{ strokeWidth: 2.5 }}
                        strokeLinecap="round"
                      />
                      <Shape
                        className="mark"
                        shape={look(v.id).shape}
                        x={12}
                        y={6}
                        r={4.5}
                        style={{ strokeWidth: 0 }}
                      />
                    </>
                  ) : (
                    <circle className="open" cx="12" cy="6" r="4.5" />
                  )}
                </svg>
              ),
              { link } = links.find((l) => l.id === v.id) || {};
            return (
              <li key={v.id || "none"} data-crew={paint(v.id)}>
                {link ? (
                  <a
                    className="routePill"
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                    title="Open in Google Maps"
                  >
                    {key}
                    {v.name}
                    {part(link)}
                    <span className="offscreen"> in Google Maps</span>
                    <I.ArrowUpRight size={13} aria-hidden="true" />
                  </a>
                ) : (
                  <span className="routePill">
                    {key}
                    {v.name}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="routeText">
        <div className="offscreen">
          {runs.map((v) => {
            const stops = v.run.stops.map(
              (s, i) => (look(v.id) ? `stop ${i + 1}, ` : "") + orderIn(s),
            );
            return (
              <p key={v.id || "none"}>
                {v.name && v.name + ": "}
                {look(v.id) && start
                  ? `from the start to ${stops.join("; ")}; and back to the start.`
                  : stops.join("; ") + "."}
              </p>
            );
          })}
        </div>
        <p>Straight lines between postal codes. Google Maps has the roads.</p>
        {lost.length > 0 && (
          <p>
            {lost.length === 1
              ? `Order #${lost[0].v.o.id} is not on the map, as we do not know its postal code.`
              : `${lost.length} stops are not on the map, as we do not know their postal codes.`}
          </p>
        )}
        {/* With names above, each of them opens its own route. */}
        {!runs.some((v) => v.name) &&
          links.map(({ link }) => (
            <a key="all" href={link.url} target="_blank" rel="noreferrer">
              <I.Route size={16} aria-hidden="true" />
              {link.count < link.all
                ? "Next " +
                  link.count +
                  (link.count === 1 ? " stop" : " stops") +
                  " in Google Maps"
                : "Open route in Google Maps"}
            </a>
          ))}
      </div>
    </article>
  );
}
// Squares as large as the scale says, from its bar on.
function Grid({ width, height, scale: { size, text } }) {
  const x = 14,
    y = height - 13,
    // The first line at or before the edge.
    lines = (from, to) => {
      const all = [];
      for (let v = from - Math.ceil(from / size) * size; v < to; v += size)
        if (v > 0) all.push(v);
      return all;
    };
  return (
    <>
      <path
        className="grid"
        d={
          lines(x, width)
            .map((v) => `M${v.toFixed(1)} 0V${height}`)
            .join("") +
          lines(y, height)
            .map((v) => `M0 ${v.toFixed(1)}H${width}`)
            .join("")
        }
      />
      <path className="scale" d={`M${x} ${y - 5}v5h${size.toFixed(1)}v-5`} />
      <text className="name" x={x + size + 7} y={y + 1}>
        {text}
      </text>
    </>
  );
}
