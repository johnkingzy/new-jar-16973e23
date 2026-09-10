import { useRef, useState } from "react";
import { Button, Input } from "antd";
import { Paperclip, Send } from "lucide-react";

export function BrainComposer({
  disabled,
  sending,
  onSend,
  onFile,
}: {
  disabled: boolean;
  sending: boolean;
  onSend: (text: string) => void;
  onFile: (file: File) => void;
}) {
  const [text, setText] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const submit = () => {
    const next = text.trim();
    if (!next || disabled || sending) return;
    onSend(next);
    setText("");
  };

  return (
    <div
      className="brain-composer"
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        const file = e.dataTransfer.files[0];
        if (file) onFile(file);
      }}
    >
      <input
        ref={fileRef}
        type="file"
        className="hidden"
        accept=".pdf,.png,.jpg,.jpeg,.csv,.txt,.json,.xlsx,application/pdf,image/png,image/jpeg,text/csv,text/plain,application/json"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.currentTarget.value = "";
        }}
      />
      <div className="flex items-end gap-2">
        <Button
          type="text"
          icon={<Paperclip size={16} />}
          disabled={disabled}
          onClick={() => fileRef.current?.click()}
          aria-label="Attach a file"
        />
        <Input.TextArea
          autoSize={{ minRows: 1, maxRows: 4 }}
          value={text}
          disabled={disabled}
          placeholder="45 out to Sam Friday"
          onChange={(e) => setText(e.target.value)}
          onPressEnter={(e) => {
            if (!e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <Button
          type="primary"
          icon={<Send size={14} />}
          loading={sending}
          disabled={disabled || !text.trim()}
          onClick={submit}
        />
      </div>
    </div>
  );
}
