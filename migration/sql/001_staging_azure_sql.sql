/* Área de staging común. No es el esquema operativo final de WMS. */
IF NOT EXISTS (SELECT 1 FROM sys.schemas WHERE name = N'migration')
    EXEC(N'CREATE SCHEMA migration AUTHORIZATION dbo');
GO

IF OBJECT_ID(N'migration.runs', N'U') IS NULL
BEGIN
    CREATE TABLE migration.runs (
        run_id uniqueidentifier NOT NULL CONSTRAINT pk_migration_runs PRIMARY KEY,
        application nvarchar(16) NOT NULL,
        source_engine nvarchar(32) NOT NULL,
        source_version nvarchar(32) NULL,
        manifest_sha256 char(64) NOT NULL,
        started_at datetime2(6) NOT NULL,
        completed_at datetime2(6) NULL,
        status nvarchar(24) NOT NULL,
        CONSTRAINT ck_migration_runs_app CHECK (application IN (N'wms', N'pip')),
        CONSTRAINT ck_migration_runs_status CHECK (status IN (N'loading', N'validated', N'failed', N'promoted'))
    );
END;
GO

IF OBJECT_ID(N'migration.raw_records', N'U') IS NULL
BEGIN
    CREATE TABLE migration.raw_records (
        run_id uniqueidentifier NOT NULL,
        collection_name nvarchar(128) NOT NULL,
        record_id nvarchar(128) NOT NULL,
        dexie_id nvarchar(180) NULL,
        source_created nvarchar(40) NULL,
        source_updated nvarchar(40) NULL,
        payload nvarchar(max) NOT NULL,
        payload_sha256 char(64) NOT NULL,
        loaded_at datetime2(6) NOT NULL CONSTRAINT df_raw_records_loaded DEFAULT SYSUTCDATETIME(),
        CONSTRAINT pk_migration_raw_records PRIMARY KEY (run_id, collection_name, record_id),
        CONSTRAINT fk_raw_records_run FOREIGN KEY (run_id) REFERENCES migration.runs(run_id),
        CONSTRAINT ck_raw_records_json CHECK (ISJSON(payload) = 1)
    );
END;
GO

IF OBJECT_ID(N'migration.raw_files', N'U') IS NULL
BEGIN
    CREATE TABLE migration.raw_files (
        run_id uniqueidentifier NOT NULL,
        collection_name nvarchar(128) NOT NULL,
        record_id nvarchar(128) NOT NULL,
        field_name nvarchar(128) NOT NULL,
        original_name nvarchar(512) NOT NULL,
        object_key nvarchar(1024) NOT NULL,
        content_length bigint NOT NULL,
        content_sha256 char(64) NOT NULL,
        loaded_at datetime2(6) NOT NULL CONSTRAINT df_raw_files_loaded DEFAULT SYSUTCDATETIME(),
        CONSTRAINT pk_migration_raw_files PRIMARY KEY (run_id, collection_name, record_id, field_name, original_name),
        CONSTRAINT fk_raw_files_run FOREIGN KEY (run_id) REFERENCES migration.runs(run_id),
        CONSTRAINT ck_raw_files_length CHECK (content_length >= 0)
    );
END;
GO
