CREATE TABLE photo_likes (
  photo TEXT NOT NULL,
  visitor TEXT NOT NULL,
  PRIMARY KEY (photo, visitor)
);
CREATE TABLE photo_messages (
  id TEXT PRIMARY KEY NOT NULL,
  photo TEXT NOT NULL,
  message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 60),
  created_at INTEGER NOT NULL
);
CREATE INDEX photo_messages_by_photo ON photo_messages (photo, created_at DESC, id DESC);
CREATE INDEX photo_messages_recent ON photo_messages (created_at DESC, id DESC);
