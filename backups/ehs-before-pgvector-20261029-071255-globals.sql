--
-- PostgreSQL database cluster dump
--

\restrict 3PC2M0hTuyYUQU7pazTFKVHeKm2iyNobaLHF9NkPsmRK8314h4ThqdbnGrzMpvi

SET default_transaction_read_only = off;

SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;

--
-- Roles
--

CREATE ROLE ehs;
ALTER ROLE ehs WITH SUPERUSER INHERIT CREATEROLE CREATEDB LOGIN REPLICATION BYPASSRLS PASSWORD 'SCRAM-SHA-256$4096:zTpafsfM1zaCoV1UmQf4Ng==$cwJ946Gi5C6KtQ1jhROS5UIGyVX2yawE+ls7JbCDerI=:Z/1iXx5mvqu5kpPs1Z+hIyTtK/jYKUyAxxZMGQULn68=';

--
-- User Configurations
--








\unrestrict 3PC2M0hTuyYUQU7pazTFKVHeKm2iyNobaLHF9NkPsmRK8314h4ThqdbnGrzMpvi

--
-- PostgreSQL database cluster dump complete
--

