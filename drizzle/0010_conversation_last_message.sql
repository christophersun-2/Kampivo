-- The inbox shows the newest message of each conversation. Keeping a copy
-- here makes the inbox one query, not one query per conversation.
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS last_message_body text;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS last_message_sender_id text;

-- Fill the column for conversations that already have messages.
UPDATE conversations c
SET last_message_body = m.body,
    last_message_sender_id = m.sender_id
FROM (
  SELECT DISTINCT ON (conversation_id) conversation_id, body, sender_id
  FROM messages
  ORDER BY conversation_id, created_at DESC
) m
WHERE m.conversation_id = c.id
  AND c.last_message_body IS NULL;
