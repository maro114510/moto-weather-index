import { type FormEvent, useEffect, useRef, useState } from "react";
import { getIndex, type PlaceCandidate, searchPlaces } from "../api";
import { jstHour, jstToday } from "../clock";
import { INDEX_MIN_HEIGHT, IndexView } from "../components/IndexView";
import { PageTitle } from "../components/PageTitle";
import { DateSelect, HourSelect } from "../components/Pickers";
import { RemoteView } from "../components/Remote";
import { usePlace } from "../place";
import { useRemote } from "../useRemote";

/**
 * `pick` counts the rider's taps, so tapping the chosen candidate again brings
 * the section back into view.
 */
function Chosen({ place, pick }: { place: PlaceCandidate; pick: number }) {
  const section = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: every tap runs it
  useEffect(() => {
    section.current?.scrollIntoView();
    heading.current?.focus({ preventScroll: true });
  }, [pick]);

  const today = jstToday();
  const [date, setDate] = useState(today);
  const [hour, setHour] = useState(() => jstHour());
  const state = useRemote(
    (signal) => getIndex(place, { date, hour }, signal),
    `${place.latitude},${place.longitude},${date},${hour}`,
  );

  return (
    <section
      ref={section}
      aria-labelledby="search-chosen"
      className="scroll-mt-20 space-y-4"
    >
      <h2 id="search-chosen" ref={heading} tabIndex={-1} className="sr-only">
        {place.name}の指数
      </h2>
      <div className="flex gap-3">
        <DateSelect
          id="search-date"
          today={today}
          value={date}
          onChange={setDate}
        />
        <HourSelect id="search-hour" value={hour} onChange={setHour} />
      </div>
      <RemoteView state={state} className={INDEX_MIN_HEIGHT}>
        {(index) => <IndexView index={index} />}
      </RemoteView>
    </section>
  );
}

type Candidates = { places: PlaceCandidate[]; term: string };

function sameCandidate(a: PlaceCandidate, b: PlaceCandidate | null) {
  return a.latitude === b?.latitude && a.longitude === b?.longitude;
}

function Results({
  places,
  chosen,
  onPick,
}: {
  places: PlaceCandidate[];
  chosen: PlaceCandidate | null;
  onPick: (place: PlaceCandidate) => void;
}) {
  if (places.length === 0) {
    return (
      <p role="status" className="text-slate-600">
        該当する地点が見つかりませんでした。
      </p>
    );
  }
  return (
    <ul
      aria-label="検索結果"
      className="divide-y divide-slate-100 overflow-hidden rounded-xl bg-white shadow-sm"
    >
      {places.map((place) => (
        <li key={`${place.latitude},${place.longitude}`}>
          <button
            type="button"
            aria-pressed={sameCandidate(place, chosen)}
            onClick={() => onPick(place)}
            className="group w-full px-4 py-3 text-left hover:bg-slate-50 aria-pressed:bg-slate-900 aria-pressed:text-white aria-pressed:hover:bg-slate-900"
          >
            <span className="font-medium">{place.name}</span>
            {place.region && (
              <span className="ml-2 text-slate-500 text-sm group-aria-pressed:text-slate-300">
                {place.region}
              </span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function SearchPage() {
  const [text, setText] = useState("");
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [chosen, setChosen] = useState<PlaceCandidate | null>(null);
  const [picks, setPicks] = useState(0);
  const { choosePlace } = usePlace();
  const state = useRemote<Candidates | null>(
    async (signal) =>
      submitted === null
        ? null
        : { places: await searchPlaces(submitted, signal), term: submitted },
    submitted ?? "",
  );

  function pick(candidate: PlaceCandidate) {
    setChosen(candidate);
    setPicks((count) => count + 1);
    choosePlace({
      name: candidate.name,
      latitude: candidate.latitude,
      longitude: candidate.longitude,
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const term = text.trim();
    if (term === "") return;
    setChosen(null);
    setSubmitted(term);
  }

  return (
    <div className="space-y-6">
      <PageTitle name="地域・日付指定" />
      <h1 className="font-bold text-3xl text-slate-900">地域・日付指定</h1>

      <form onSubmit={submit} className="flex gap-2">
        <input
          type="search"
          aria-label="地名"
          placeholder="例: 箱根、金沢"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-4 py-2"
        />
        <button
          type="submit"
          className="rounded-lg bg-slate-900 px-5 py-2 font-medium text-white hover:bg-slate-700"
        >
          検索
        </button>
      </form>

      {submitted !== null && (
        <RemoteView state={state}>
          {(result) =>
            result && (
              <Results places={result.places} chosen={chosen} onPick={pick} />
            )
          }
        </RemoteView>
      )}

      {chosen && (
        <Chosen
          key={`${chosen.latitude},${chosen.longitude}`}
          place={chosen}
          pick={picks}
        />
      )}
    </div>
  );
}
