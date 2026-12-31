import { aboutPerson } from "../../lib/visitor";
import { follow } from "./follow-actions";

/** Follow, for a gallery, an artist or a show. Someone signed out is asked to sign in first. */
export async function FollowButton({ type, slug, from }: { type: "gallery" | "artist" | "show"; slug: string; from: string }) {
  const state = await aboutPerson<{ following: boolean }>(`/follows/${type}/${encodeURIComponent(slug)}`);
  return (
    <form action={follow.bind(null, type, slug, from, state?.following ? "unfollow" : "follow")}>
      <button className="button-quiet">{state?.following ? "Following. Stop" : "Follow"}</button>
    </form>
  );
}
