import crypto from "crypto";
import { getPool } from "../db.js";

const REFRESH_TOKEN_TTL_DAYS = 30;

// ============================================================
// GENEROWANIE I HASHOWANIE TOKENA
// ============================================================

const generateRefreshToken = () => {
  return crypto.randomBytes(64).toString("base64url");
};

const hashRefreshToken = (token) => {
  return crypto.createHash("sha256").update(token).digest("hex");
};

// ============================================================
// TWORZENIE NOWEJ SESJI
// ============================================================

export const createRefreshSession = async (userId) => {
  const pool = getPool();

  const refreshToken = generateRefreshToken();
  const tokenHash = hashRefreshToken(refreshToken);
  const familyId = crypto.randomUUID();

  await pool.execute(
    `
      INSERT INTO refresh_sessions (
        user_id,
        family_id,
        token_hash,
        expires_at
      )
      VALUES (
        ?,
        ?,
        ?,
        DATE_ADD(NOW(), INTERVAL ? DAY)
      )
    `,
    [userId, familyId, tokenHash, REFRESH_TOKEN_TTL_DAYS],
  );

  return refreshToken;
};

// ============================================================
// ROTACJA TOKENA
// ============================================================

export const rotateRefreshSession = async (refreshToken) => {
  if (!refreshToken || typeof refreshToken !== "string") {
    return null;
  }

  const pool = getPool();
  const connection = await pool.getConnection();

  const tokenHash = hashRefreshToken(refreshToken);
  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    const [rows] = await connection.execute(
      `
        SELECT
          id,
          user_id,
          family_id,
          revoked_at,
          (expires_at > NOW()) AS is_valid
        FROM refresh_sessions
        WHERE token_hash = ?
        FOR UPDATE
      `,
      [tokenHash],
    );

    if (rows.length === 0) {
      await connection.rollback();
      transactionStarted = false;
      return null;
    }

    const session = rows[0];

    // Wykrycie ponownego użycia unieważnionego tokena.
    if (session.revoked_at !== null) {
      await connection.execute(
        `
          UPDATE refresh_sessions
          SET revoked_at = COALESCE(revoked_at, NOW())
          WHERE family_id = ?
        `,
        [session.family_id],
      );

      await connection.commit();
      transactionStarted = false;

      return null;
    }

    // Sprawdzenie wygaśnięcia przez MySQL.
    if (Number(session.is_valid) !== 1) {
      await connection.execute(
        `
          UPDATE refresh_sessions
          SET revoked_at = NOW()
          WHERE id = ?
        `,
        [session.id],
      );

      await connection.commit();
      transactionStarted = false;

      return null;
    }

    // Unieważnienie poprzedniego tokena.
    await connection.execute(
      `
        UPDATE refresh_sessions
        SET revoked_at = NOW()
        WHERE id = ?
      `,
      [session.id],
    );

    // Wygenerowanie nowego tokena w tej samej rodzinie.
    const newRefreshToken = generateRefreshToken();
    const newTokenHash = hashRefreshToken(newRefreshToken);

    await connection.execute(
      `
        INSERT INTO refresh_sessions (
          user_id,
          family_id,
          token_hash,
          expires_at
        )
        VALUES (
          ?,
          ?,
          ?,
          DATE_ADD(NOW(), INTERVAL ? DAY)
        )
      `,
      [
        session.user_id,
        session.family_id,
        newTokenHash,
        REFRESH_TOKEN_TTL_DAYS,
      ],
    );

    await connection.commit();
    transactionStarted = false;

    return {
      userId: session.user_id,
      refreshToken: newRefreshToken,
    };
  } catch (error) {
    if (transactionStarted) {
      await connection.rollback();
    }

    throw error;
  } finally {
    connection.release();
  }
};

// ============================================================
// UNIEWAŻNIENIE SESJI NA PODSTAWIE TOKENA
// ============================================================

export const revokeRefreshSession = async (refreshToken) => {
  if (!refreshToken || typeof refreshToken !== "string") {
    return;
  }

  const pool = getPool();
  const tokenHash = hashRefreshToken(refreshToken);

  await pool.execute(
    `
      UPDATE refresh_sessions
      SET revoked_at = COALESCE(revoked_at, NOW())
      WHERE token_hash = ?
    `,
    [tokenHash],
  );
};

// ============================================================
// UNIEWAŻNIENIE WSZYSTKICH SESJI UŻYTKOWNIKA
// ============================================================

export const revokeAllUserSessions = async (userId) => {
  const pool = getPool();

  await pool.execute(
    `
      UPDATE refresh_sessions
      SET revoked_at = COALESCE(revoked_at, NOW())
      WHERE user_id = ?
    `,
    [userId],
  );
};

// ============================================================
// AUTOMATYCZNE CZYSZCZENIE STARYCH SESJI
// ============================================================

export const cleanupOldRefreshSessions = async () => {
  const pool = getPool();

  const [result] = await pool.execute(
    `
      DELETE FROM refresh_sessions
      WHERE
        (
          revoked_at IS NOT NULL
          AND revoked_at < DATE_SUB(NOW(), INTERVAL 30 DAY)
        )
        OR
        (
          revoked_at IS NULL
          AND expires_at < DATE_SUB(NOW(), INTERVAL 30 DAY)
        )
    `,
  );

  return result.affectedRows;
};
