import type { ReactNode } from "react";
import { Button, Dropdown } from "antd";
import { Ellipsis } from "lucide-react";

export type RowAction = {
  key: string;
  label: string;
  icon: ReactNode;
  danger?: boolean;
  onClick: () => void;
};

export function RowActions({ actions, label = "More" }: { actions: RowAction[]; label?: string }) {
  if (actions.length === 0) return null;
  if (actions.length <= 2) {
    return (
      <div className="row-actions">
        {actions.map((action) => (
          <button
            key={action.key}
            type="button"
            className={action.danger ? "row-action row-action-danger" : "row-action"}
            onClick={action.onClick}
          >
            {action.label}
          </button>
        ))}
      </div>
    );
  }
  return (
    <Dropdown
      trigger={["click"]}
      placement="bottomRight"
      menu={{
        items: actions.map((action) => ({
          key: action.key,
          label: action.label,
          icon: action.icon,
          onClick: action.onClick,
          ...(action.danger ? { danger: true } : {}),
        })),
      }}
    >
      <Button
        type="text"
        shape="circle"
        size="large"
        aria-label={label}
        icon={<Ellipsis size={16} />}
      />
    </Dropdown>
  );
}
