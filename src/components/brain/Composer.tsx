import { useState } from "react";
import { ArrowUp, Paperclip, Square } from "lucide-react";
import { FileUploadTrigger } from "@/components/prompt-kit/file-upload";
import {
  PromptInput,
  PromptInputAction,
  PromptInputActions,
  PromptInputTextarea,
} from "@/components/prompt-kit/prompt-input";
import { Button } from "@/components/ui/button";

export const BRAIN_UPLOAD_ACCEPT =
  ".pdf,.png,.jpg,.jpeg,.csv,.txt,.json,.xlsx,application/pdf,image/png,image/jpeg,text/csv,text/plain,application/json";

export function BrainComposer({
  disabled,
  sending,
  onSend,
  onStop,
}: {
  disabled: boolean;
  sending: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
}) {
  const [text, setText] = useState("");

  const submit = () => {
    const next = text.trim();
    if (!next || disabled || sending) return;
    onSend(next);
    setText("");
  };

  return (
    <div className="brain-composer">
      <PromptInput
        value={text}
        onValueChange={setText}
        isLoading={sending}
        disabled={disabled}
        onSubmit={submit}
        className="bg-card/90 border-glass-border shadow-none"
      >
        <PromptInputTextarea
          placeholder="45 out to Sam Friday"
          className="text-foreground min-h-11"
        />
        <PromptInputActions className="justify-between">
          <FileUploadTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={disabled}
              aria-label="Attach a file"
            >
              <Paperclip />
            </Button>
          </FileUploadTrigger>
          <PromptInputAction tooltip={sending ? "Stop" : "Send"}>
            {sending ? (
              <Button
                type="button"
                variant="default"
                size="icon"
                className="rounded-full"
                aria-label="Stop"
                onClick={(event) => {
                  event.stopPropagation();
                  onStop();
                }}
              >
                <Square className="fill-current" />
              </Button>
            ) : (
              <Button
                type="button"
                variant="default"
                size="icon"
                className="rounded-full"
                disabled={disabled || !text.trim()}
                aria-label="Send"
                onClick={(event) => {
                  event.stopPropagation();
                  submit();
                }}
              >
                <ArrowUp />
              </Button>
            )}
          </PromptInputAction>
        </PromptInputActions>
      </PromptInput>
    </div>
  );
}
