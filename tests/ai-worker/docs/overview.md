# ai-worker-tests

ai-worker's tests (PW8) through its router against the real files-worker (SQLite with every
migration, in-memory R2, the real policy engine). The model is a deterministic stand-in: word
hashing for embeddings, and an answerer that cites the best-matching source and records every
prompt, so tests can prove which text was ever sent to the model.
