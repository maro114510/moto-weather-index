const SERVICE_NAME = "ツーリング日和指数";

/** Names the screen in the document title, which React hoists into the head. */
export function PageTitle({ name }: { name: string }) {
  return <title>{`${name} | ${SERVICE_NAME}`}</title>;
}
