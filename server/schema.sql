CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS datasets (
 id uuid primary key default gen_random_uuid(), owner text not null, name text not null,
 hash text not null, license text not null, docs int not null, queries int not null,
 labelled int not null, tokens int not null, created timestamptz default now(), unique(owner, hash)
);
CREATE TABLE IF NOT EXISTS docs (
 dataset uuid references datasets on delete cascade, id text, title text not null, body text not null,
 terms tsvector generated always as (to_tsvector('english',body)) stored, primary key(dataset,id)
);
CREATE INDEX IF NOT EXISTS doc_terms ON docs USING gin(terms);
CREATE TABLE IF NOT EXISTS queries (
 dataset uuid references datasets on delete cascade, id text, body text not null, labels jsonb not null,
 primary key(dataset,id)
);
CREATE TABLE IF NOT EXISTS models (
 id uuid primary key default gen_random_uuid(), owner text not null, name text not null,
 provider text not null, url text not null default '', dims int, unique(owner,name,provider,url)
);
CREATE TABLE IF NOT EXISTS vectors (
 dataset uuid, doc text, model uuid references models on delete cascade, preset text, part int, embedding vector not null,
 foreign key(dataset,doc) references docs on delete cascade, primary key(dataset,model,preset,doc,part)
);
CREATE TABLE IF NOT EXISTS jobs (
 id uuid primary key default gen_random_uuid(), owner text not null, dataset uuid not null references datasets on delete cascade,
 model uuid references models, kind text not null, config jsonb not null, name text not null, created timestamptz default now(),
 status text default 'queued' check(status in ('queued','running','completed','completed_with_errors','failed','cancelled')),
 done int not null default 0, total int not null, metrics jsonb, error text
);
CREATE INDEX IF NOT EXISTS jobs_owner ON jobs(owner,created desc);
CREATE TABLE IF NOT EXISTS cases (
 job uuid references jobs on delete cascade, query text, status text not null, metrics jsonb, hits jsonb, ms real, error text,
 primary key(job,query)
);
CREATE TABLE IF NOT EXISTS gates (
 owner text, dataset uuid references datasets on delete cascade, rules jsonb not null, primary key(owner,dataset)
);
CREATE TABLE IF NOT EXISTS usage (owner text, day date, count int not null, primary key(owner,day));
CREATE TABLE IF NOT EXISTS "session" (
 sid varchar primary key, sess json not null, expire timestamp(6) not null
);
CREATE INDEX IF NOT EXISTS session_expiry ON "session" (expire);
CREATE TABLE IF NOT EXISTS reports (
 job uuid primary key references jobs on delete cascade,
 token uuid unique not null default gen_random_uuid(),
 title text not null, published timestamptz not null default now()
);
