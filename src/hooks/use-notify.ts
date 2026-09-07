import { App } from "antd";

/**
 * Toasts, via antd's App context rather than the static `message` import.
 *
 * The static import renders outside the ConfigProvider tree, so it silently misses
 * the theme and shows light chrome in dark mode. Going through the context also
 * means one place to change if these become notifications later.
 */
export function useNotify() {
  const { message } = App.useApp();

  return {
    ok: (text: string) => void message.success(text),
    fail: (text: string) => void message.error(text),
    info: (text: string) => void message.info(text),
  };
}
