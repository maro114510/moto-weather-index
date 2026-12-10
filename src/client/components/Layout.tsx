import { CalendarDays, House, Search, Settings } from "lucide-react";
import { type ReactNode, type RefObject, useEffect, useRef } from "react";
import { Link, NavLink, useLocation } from "react-router";

const NAV_ITEMS = [
  { to: "/", label: "ホーム", icon: House },
  { to: "/search", label: "地域検索", icon: Search },
  { to: "/calendar", label: "カレンダー", icon: CalendarDays },
  { to: "/settings", label: "設定", icon: Settings },
] as const;

/**
 * Moves focus to the screen's main heading when the path changes, so a screen
 * reader announces the new screen. The first load keeps the browser's default.
 */
function useFocusHeadingOnNavigation(main: RefObject<HTMLElement | null>) {
  const { pathname } = useLocation();
  const shown = useRef(pathname);

  useEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    const heading = main.current?.querySelector("h1");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus();
  }, [pathname, main]);
}

/**
 * Keeps the sticky header from covering the element that receives focus.
 * The header grows with the text size, so its height is measured instead of
 * fixed in CSS.
 */
function useScrollPaddingBelow(header: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = header.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const update = () => {
      root.style.scrollPaddingTop = `${el.getBoundingClientRect().height}px`;
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.scrollPaddingTop = "";
    };
  }, [header]);
}

export function Layout({ children }: { children: ReactNode }) {
  const main = useRef<HTMLElement>(null);
  useFocusHeadingOnNavigation(main);
  const header = useRef<HTMLElement>(null);
  useScrollPaddingBelow(header);

  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-br from-blue-50 to-green-50 text-slate-800">
      <header
        ref={header}
        className="sticky top-0 z-10 border-slate-200 border-b bg-white/80 backdrop-blur"
      >
        <div className="mx-auto flex min-h-16 max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2">
          <Link to="/" className="font-bold text-lg text-slate-900">
            ツーリング日和指数
          </Link>
          <nav aria-label="メイン" className="flex flex-wrap gap-1">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === "/"}
                className={({ isActive }) =>
                  `flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm ${
                    isActive
                      ? "bg-slate-900 text-white forced-colors:outline-2"
                      : "text-slate-600 hover:bg-slate-100"
                  }`
                }
              >
                <Icon aria-hidden className="size-4" />
                <span className="max-sm:sr-only">{label}</span>
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      <main ref={main} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">
        {children}
      </main>

      <footer className="border-slate-200 border-t bg-white/70">
        <div className="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-6 text-slate-600 text-sm sm:flex-row sm:items-center sm:justify-between">
          <p>
            天気情報は参考用です。ツーリング前には必ず公式の気象情報をご確認ください。
          </p>
          <ul className="flex flex-wrap gap-4">
            <li>
              <Link to="/terms" className="hover:underline">
                利用規約
              </Link>
            </li>
            <li>
              <Link to="/privacy" className="hover:underline">
                プライバシーポリシー
              </Link>
            </li>
            <li>
              <a
                href="https://open-meteo.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:underline"
              >
                Open-Meteo
              </a>
            </li>
          </ul>
        </div>
      </footer>
    </div>
  );
}
