-- useChat message ids are not UUIDs. Retry identity is the string the client sends.
ALTER TABLE public.brain_messages
  ALTER COLUMN client_message_id TYPE text USING client_message_id::text;
