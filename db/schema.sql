-- Estructura de la tabla de la prueba de redEMC.
-- El servidor la ejecuta al arrancar (CREATE TABLE IF NOT EXISTS), por lo que
-- también se puede correr a mano en cualquier MySQL 8.

CREATE TABLE IF NOT EXISTS personas (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nombre     VARCHAR(100) NOT NULL,
  -- Collation insensible a mayúsculas: "Ana@x.com" y "ana@X.com" son el mismo email.
  email      VARCHAR(254) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  -- Opcional. Los NULL no chocan entre sí en un índice UNIQUE, los números sí.
  telefono   CHAR(9) NULL,
  -- Fecha de inserción, guardada en UTC.
  creado_en  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- Sube en cada edición. Al editar o borrar se manda la versión que se tenía
  -- a la vista: si no coincide, otra persona cambió el contacto en el medio.
  version    INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_personas_email (email),
  UNIQUE KEY uq_personas_telefono (telefono),
  -- Para el filtro por fecha de registro.
  KEY idx_personas_creado_en (creado_en)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;
