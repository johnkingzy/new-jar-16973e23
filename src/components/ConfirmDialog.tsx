import { Modal, Typography } from "antd";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Say what will actually happen, including what survives. */
  description: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** Red confirm button. Off for reversible things like unlinking. */
  destructive?: boolean;
  pending?: boolean;
  onConfirm: () => void;
}

/**
 * One modal for every "are you sure" in the app, so removing a jar and stopping a
 * repeat ask in the same voice.
 *
 * A component rather than `Modal.confirm`: the imperative version can't be driven
 * from render state, and these all hang off "which row did they click".
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  destructive = false,
  pending = false,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onCancel={() => onOpenChange(false)}
      onOk={onConfirm}
      title={title}
      okText={confirmLabel}
      cancelText={cancelLabel}
      okButtonProps={{ danger: destructive, loading: pending, size: "large" }}
      cancelButtonProps={{ size: "large" }}
      centered
      destroyOnHidden
      width="min(420px, calc(100vw - 1.5rem))"
    >
      <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
        {description}
      </Typography.Paragraph>
    </Modal>
  );
}
