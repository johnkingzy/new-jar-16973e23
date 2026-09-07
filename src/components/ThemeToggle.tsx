import { Moon, Sun } from "lucide-react";
import { Button } from "antd";
import { useThemeMode } from "@/theme/theme-mode";

/**
 * The button only reflects state now. Mode lives in AppThemeProvider, because antd's
 * ConfigProvider needs it too and two copies of "is it dark" would drift.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const { mode, toggle } = useThemeMode();
  const isDark = mode === "dark";

  return (
    <Button
      type="text"
      shape="circle"
      size="large"
      onClick={toggle}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      {...(className ? { className } : {})}
      icon={isDark ? <Sun size={18} /> : <Moon size={18} />}
    />
  );
}
