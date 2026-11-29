# ai-worker

Pagewell's chat with documents (milestone PW8): ask a question about one or more documents and
get an answer with page citations.

- **Index.** A document version's page text (the drive stores it when the editor saves or opens
  the document) is cut into ~800-character chunks on sentence boundaries, each an exact slice of
  its page. Each chunk is embedded with Workers AI (`@cf/baai/bge-base-en-v1.5`, the document's
  name in front) and kept in D1 as an 8-bit quantized vector (`ai_chunks`, migration 270). A
  version is indexed on its first ask; at most 400 chunks per version.
- **Retrieve.** The documents are the ones named (each must be readable by the person, as
  files-worker decides; any miss is a 404 for the whole ask) or their 30 most recent. Only those
  documents' current versions are read from the index, scored by meaning plus the question's exact
  words; the best six go to the model.
- **Answer.** Workers AI (`@cf/google/gemma-4-26b-a4b-it`, a Free-plan model) through AI Gateway
  with payload logging off. Sources are delimited data; the answer cites them as [n]; markers that
  point at no given source are dropped; each citation names the document, version, page and the
  sentence that supports it (for highlighting).
- **Quota and metering.** `ai.asks_daily` per org (free tier 50); `ai_asks` and `ai_tokens` usage
  records; an `ai.asked` audit entry with counts only. Questions and answers are not stored or
  logged.
- **Housekeeping.** Daily: index rows for replaced versions and deleted documents are removed.

Routes (under `/v1/organizations/{org}`): `POST /ask`, `GET /ai/usage`.
