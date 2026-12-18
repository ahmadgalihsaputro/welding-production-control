-- Global queue numbers must never be reused after a row is deleted and must be
-- safe under concurrent inserts. A sequence provides both properties.
CREATE SEQUENCE "QueueItem_no_seq";

-- Continue after the highest number already handed out. When the table is
-- empty, setval(..., 1, false) makes the first nextval() return 1.
SELECT setval('"QueueItem_no_seq"', COALESCE((SELECT MAX("no") FROM "QueueItem"), 0) + 1, false);
