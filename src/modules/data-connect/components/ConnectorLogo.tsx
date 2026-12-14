/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { DatabaseOutlined } from "@ant-design/icons";

import apiLogo from "@/modules/data-connect/assets/connectors/api.svg";
import dorisLogo from "@/modules/data-connect/assets/connectors/doris.svg";
import hanaLogo from "@/modules/data-connect/assets/connectors/hana.png";
import mariadbLogo from "@/modules/data-connect/assets/connectors/mariadb.png";
import mysqlLogo from "@/modules/data-connect/assets/connectors/mysql.png";
import opensearchLogo from "@/modules/data-connect/assets/connectors/opensearch.png";
import oracleLogo from "@/modules/data-connect/assets/connectors/oracle.png";
import postgresqlLogo from "@/modules/data-connect/assets/connectors/postgresql.png";
import starrocksLogo from "@/modules/data-connect/assets/connectors/starrocks.svg";
import sqlserverLogo from "@/modules/data-connect/assets/connectors/sqlserver.png";

// Database logos use pinned DBeaver assets; HTTP API uses an original OpenBKN icon.
// Unknown types keep the generic icon.
const CONNECTOR_LOGOS = new Map([
  ["doris", dorisLogo],
  ["hana", hanaLogo],
  ["http", apiLogo],
  ["mariadb", mariadbLogo],
  ["mysql", mysqlLogo],
  ["opensearch", opensearchLogo],
  ["oracle", oracleLogo],
  ["postgresql", postgresqlLogo],
  ["sqlserver", sqlserverLogo],
  ["starrocks", starrocksLogo],
]);

export function ConnectorLogo({
  connectorType,
  className,
}: {
  connectorType: string;
  className: string;
}) {
  const logo = CONNECTOR_LOGOS.get(connectorType);

  return (
    <span aria-hidden className={className}>
      {logo ? <img alt="" src={logo} /> : <DatabaseOutlined />}
    </span>
  );
}
