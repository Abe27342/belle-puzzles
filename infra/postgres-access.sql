--  Run with psql as the administrator that creates the application tables.
--
-- This script initializes minimal permissioned accounts:
-- belle_app is the production runtime login. belle_staging is for local development.
-- Each can connect to its own Belle database (production / staging respectively) but not the other.
-- In its database, it can read and write application data, but cannot modify the database schema.
-- Run with:
--
-- psql -X -d "host=$pghost dbname=postgres user=belle_admin sslmode=verify-full sslrootcert=system"
-- where $pghost is the database host i.e. belle-puzzles-db-<instance>.postgres.database.azure.com
-- Note: that gave me SSL errors as my system trust certs didn't include everything necessary on Windows,
-- but the default CA bundle installed with Git for Windows worked fine. The default install location for that is:
-- 'C:\\Program Files\\Git\\mingw64\\etc\\ssl\\certs\\ca-bundle.crt'
\set ON_ERROR_STOP on

BEGIN;
DO $$
DECLARE
    runtime_role name;
BEGIN
    FOREACH runtime_role IN ARRAY ARRAY['belle_app', 'belle_staging'] LOOP
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = runtime_role) THEN
            EXECUTE format('CREATE ROLE %I LOGIN', runtime_role);
        ELSIF EXISTS (
            SELECT FROM pg_roles r WHERE r.rolname = runtime_role AND (
                NOT r.rolcanlogin OR r.rolsuper OR r.rolcreatedb OR r.rolcreaterole
                OR r.rolreplication OR r.rolbypassrls
                OR EXISTS (SELECT FROM pg_auth_members WHERE member = r.oid)
            )
        ) THEN
            RAISE EXCEPTION '% must be an unprivileged, standalone login', runtime_role;
        END IF;
    END LOOP;
END $$;

-- CONNECT and TEMPORARY are normally granted to PUBLIC. Changing just the
-- individual role grants would leave both databases open to both logins.
GRANT CONNECT ON DATABASE belle_puzzles, belle_puzzles_staging TO CURRENT_USER;
REVOKE ALL ON DATABASE belle_puzzles FROM PUBLIC, belle_staging, belle_app;
REVOKE ALL ON DATABASE belle_puzzles_staging FROM PUBLIC, belle_app, belle_staging;
GRANT CONNECT ON DATABASE belle_puzzles TO belle_app;
GRANT CONNECT ON DATABASE belle_puzzles_staging TO belle_staging;
DO $$
BEGIN
    IF has_database_privilege('belle_app', 'belle_puzzles_staging', 'CONNECT')
       OR has_database_privilege('belle_staging', 'belle_puzzles', 'CONNECT')
       OR has_database_privilege('belle_app', 'belle_puzzles', 'CREATE,TEMP')
       OR has_database_privilege('belle_staging', 'belle_puzzles_staging', 'CREATE,TEMP') THEN
        RAISE EXCEPTION 'Unexpected effective runtime privileges; check database ownership and grants';
    END IF;
END $$;
COMMIT;

\connect belle_puzzles
\set runtime_role belle_app
\ir postgres-runtime-grants.sql

\connect belle_puzzles_staging
\set runtime_role belle_staging
\ir postgres-runtime-grants.sql
