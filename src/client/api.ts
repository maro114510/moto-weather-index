import { z } from "zod";
import {
  type Place,
  PlaceSchema,
  type TouringIndex,
  TouringIndexSchema,
} from "../domain/TouringIndex";

export type PlaceCandidate = Place & { region?: string };

const PlaceCandidateSchema = PlaceSchema.extend({
  region: z.string().optional(),
});

const HorizonSchema = z.object({ days: z.array(TouringIndexSchema) });
const PlacesSchema = z.object({ places: z.array(PlaceCandidateSchema) });

/** Every failure of the internal API, with the HTTP status or 0 when none arrived. */
export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

const RETRY_LATER = "しばらくしてから再読み込みしてください";

/** What the rider sees for a failed request, chosen by status alone; the server's message is never shown. */
function failureMessage(status: number): string {
  if (status === 0) {
    return "通信に失敗しました。接続を確認してから再読み込みしてください";
  }
  if (status === 400) {
    return "入力内容が正しくありません。場所や日付を選び直してください";
  }
  if (status === 404) {
    return "この場所の天気情報を取得できませんでした。別の場所や日付でお試しください";
  }
  if (status >= 502 && status <= 504) {
    return `天気情報の取得元につながりません。${RETRY_LATER}`;
  }
  return `予期しないエラーが発生しました。${RETRY_LATER}`;
}

export interface MomentQuery {
  date: string;
  hour: number;
}

async function request<S extends z.ZodType>(
  path: string,
  params: Record<string, string | undefined>,
  schema: S,
  signal?: AbortSignal,
): Promise<z.infer<S>> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) query.set(key, value);
  }

  let response: Response;
  try {
    response = await fetch(`${path}?${query}`, { signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiError(failureMessage(0), 0);
  }

  if (!response.ok) {
    throw new ApiError(failureMessage(response.status), response.status);
  }

  const body: unknown = await response.json().catch(() => undefined);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError(
      `サーバーの応答を読み取れませんでした。${RETRY_LATER}`,
      response.status,
    );
  }
  return parsed.data;
}

function placeParams(place: Place) {
  return {
    lat: String(place.latitude),
    lon: String(place.longitude),
    name: place.name,
  };
}

export function getIndex(
  place: Place,
  moment?: MomentQuery,
  signal?: AbortSignal,
): Promise<TouringIndex> {
  return request(
    "/api/index",
    {
      ...placeParams(place),
      date: moment?.date,
      hour: moment === undefined ? undefined : String(moment.hour),
    },
    TouringIndexSchema,
    signal,
  );
}

export async function getHorizon(
  place: Place,
  signal?: AbortSignal,
): Promise<TouringIndex[]> {
  const { days } = await request(
    "/api/horizon",
    placeParams(place),
    HorizonSchema,
    signal,
  );
  return days;
}

export async function searchPlaces(
  query: string,
  signal?: AbortSignal,
): Promise<PlaceCandidate[]> {
  const { places } = await request(
    "/api/places",
    { q: query },
    PlacesSchema,
    signal,
  );
  return places;
}
