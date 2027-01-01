import { Link } from "@tanstack/react-router";
import { Button, Result } from "antd";
import { useJarSection } from "@/hooks/use-pot-data";

/**
 * People, sharing and settings are owner routes. The nav already hides them;
 * this catches a typed URL.
 */
export function OwnerOnly({ children }: { children: React.ReactNode }) {
  const { data, token, isOwner } = useJarSection();
  if (!data) return null;
  if (!isOwner) {
    return (
      <Result
        status="403"
        title="Owners only"
        subTitle="This part of the jar is for the person who owns it."
        extra={
          <Link to="/p/$token/activity" params={{ token }} search={(s) => s}>
            <Button type="primary">Back to Activity</Button>
          </Link>
        }
      />
    );
  }
  return children;
}
