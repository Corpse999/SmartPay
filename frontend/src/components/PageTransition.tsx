import type { ComponentType } from "react";

/**
 * Wraps a route page so it fades in when it appears (fresh mount, or an Activity-kept route becoming visible).
 *
 * Pure CSS on purpose: the View Transitions API snapshots the whole viewport, and on iOS Safari (standalone PWA)
 * that blanked the fixed, backdrop-filtered tab bar for the duration of every navigation. A CSS animation on the
 * page wrapper never touches the tab bar. Cache Components keeps hidden routes in <Activity> (display:none), and
 * CSS animations restart when an element leaves display:none, so the enter replays on every reveal without
 * keying/remounting anything. There is no exit animation (it would need a snapshot or keeping the old page mounted).
 */
export function withPageTransition<P extends object>(Page: ComponentType<P>) {
  function TransitionPage(props: P) {
    return (
      <div className="page-enter">
        <Page {...props} />
      </div>
    );
  }
  TransitionPage.displayName = `withPageTransition(${Page.displayName ?? Page.name})`;
  return TransitionPage;
}
