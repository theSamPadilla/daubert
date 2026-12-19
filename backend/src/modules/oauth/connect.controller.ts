/**
 * OAuthConnectController — Connected-session management for Daubert MCP.
 *
 * These routes are protected by the global AuthGuard (Firebase). They are NOT
 * marked @Public() — the global guard enforces Firebase authentication before
 * any handler runs.
 *
 * Routes:
 *   - POST /me/oauth/start-connect       — returns MCP URL + setup instructions.
 *   - GET  /me/oauth-sessions            — lists the caller's non-revoked sessions.
 *   - GET  /me/agent-actions             — caller's recent agent audit rows.
 *   - POST /me/oauth-sessions/:id/revoke — ownership-checked per-session revoke.
 */

import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import type { Request } from 'express';
import { In, IsNull, Repository } from 'typeorm';

import { AgentAuditLogEntity } from '../../database/entities/agent-audit-log.entity';
import { OAuthSessionEntity } from '../../database/entities/oauth-session.entity';
import { UserEntity } from '../../database/entities/user.entity';
import { OAuthService } from './oauth.service';

// ---------------------------------------------------------------------------
// Response shapes
// ---------------------------------------------------------------------------

export interface SurfaceInstructions {
  /** Ordered setup steps, rendered as a numbered list. */
  steps: string[];
  /** Optional prominent warning shown above the note (e.g. a costly default). */
  warning?: string;
  /** Optional caveat shown below the steps (e.g. Team/Enterprise plans). */
  note?: string;
}

export interface PerSurfaceInstructions {
  /** Setup instructions for Claude Desktop, claude.ai, and Cowork. */
  claudeApps: SurfaceInstructions;
  /** Setup instructions for ChatGPT. */
  chatgpt: SurfaceInstructions;
  /**
   * Setup instructions for Perplexity's custom remote connectors.
   *
   * Grouped under "Other agents" in the FE — unlike Claude and ChatGPT this
   * path is unverified. Perplexity's Dynamic Client Registration rejects
   * responses without a `client_secret`, and Daubert is a PKCE-only public
   * client that (correctly, per RFC 7591 §3.2.1) issues none, so connecting
   * may fail on their side until that is fixed.
   */
  perplexity: SurfaceInstructions;
}

export interface StartConnectResponse {
  mcpUrl: string;
  perSurfaceInstructions: PerSurfaceInstructions;
}

export interface OAuthSessionSummaryDto {
  id: string;
  organizationId: string;
  surfaceLabel: string;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface AgentActionDto {
  id: string;
  sessionId: string;
  /** Surface label of the session that performed the action ('Unknown agent' if the session row is gone). */
  agentLabel: string;
  organizationId: string;
  action: string;
  targetRef: string | null;
  status: string;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Controller
// ---------------------------------------------------------------------------

@Controller()
export class OAuthConnectController {
  constructor(
    private readonly config: ConfigService,
    private readonly oauthService: OAuthService,
    @InjectRepository(OAuthSessionEntity)
    private readonly sessionRepo: Repository<OAuthSessionEntity>,
    @InjectRepository(AgentAuditLogEntity)
    private readonly auditRepo: Repository<AgentAuditLogEntity>,
  ) {}

  // -------------------------------------------------------------------------
  // POST /me/oauth/start-connect
  // -------------------------------------------------------------------------

  /**
   * Returns the MCP server URL and per-surface paste instructions.
   *
   * POST rather than GET to leave room for future telemetry rows.
   * Protected by the global Firebase AuthGuard — no additional guards needed.
   */
  @Post('me/oauth/start-connect')
  @HttpCode(HttpStatus.OK)
  startConnect(): StartConnectResponse {
    const issuer = this.config.getOrThrow<string>('OAUTH_ISSUER_URL');
    const mcpUrl = `${issuer}/mcp`;

    const authorize =
      'Sign in to Daubert, check the organization, then click "Allow". Only cases you can access in that organization will be available.';
    const verify =
      'Ask “List my Daubert cases.” If the cases look wrong, check Account → Connected agents in Daubert. To switch organizations, disconnect Daubert in your AI app and reconnect with the correct organization.';

    return {
      mcpUrl,
      perSurfaceInstructions: {
        claudeApps: {
          steps: [
            'Open Connectors in Claude. If Daubert is already listed, click "Connect" and go to step 3. Otherwise, choose "+ Add" → "Add custom connector".',
            'Paste the MCP server URL above and click "Continue". Check the name is Daubert, choose OAuth with automatic registration (DCR), then click "Add" and connect.',
            authorize,
            'Enable Daubert under + → Connectors in your chat. Review Tool permissions to choose which actions require approval.',
            verify,
          ],
          note:
            'Claude only. On Team or Enterprise, a workspace owner or authorized manager must first add Daubert under Organization settings → Connectors → Add → Custom → Web.',
        },
        chatgpt: {
          steps: [
            'Open Plugins in ChatGPT on the web. Click the plus button (+), then "Add custom MCP server".',
            'Name it Daubert, paste the MCP server URL above under Connection and choose OAuth.',
            'Review the warning. If you agree, check "I understand and want to continue" and click "Create as a plugin". Review the tools and continue to connect.',
            authorize,
            verify,
          ],
          note:
            'If the option to add a server is missing, check your workspace permissions with an admin. Review any action requests before approving them.',
        },
        perplexity: {
          steps: [
            'Open Connectors in Perplexity, choose "+ Custom connector" → "Remote" and enter the name and MCP server URL above.',
            'Choose "Streamable HTTP" and "OAuth 2.0". Leave Client ID and Client Secret blank for automatic registration.',
            'Review the warning and click "Add" if you agree. Open the Daubert connector to sign in if prompted.',
            authorize,
            'Select Daubert in the thread where you want to use it.',
            verify,
          ],
          note:
            'Custom connectors require Perplexity Pro, Max, or Enterprise. Your admin may need to enable them. If registration fails, try Claude or ChatGPT.',
        },
      },
    };
  }

  // -------------------------------------------------------------------------
  // GET /me/oauth-sessions
  // -------------------------------------------------------------------------

  /**
   * Returns the caller's active (non-revoked) OAuth sessions.
   *
   * Token hashes are never included in the DTO shape.
   * Only sessions where `revokedAt IS NULL` are returned.
   */
  @Get('me/oauth-sessions')
  async listSessions(
    @Req() req: Request,
  ): Promise<OAuthSessionSummaryDto[]> {
    const user = (req as unknown as { user?: UserEntity }).user;
    if (!user?.id) {
      throw new UnauthorizedException('No authenticated user on request');
    }

    const sessions = await this.sessionRepo.find({
      where: { ownerUserId: user.id, revokedAt: IsNull() },
      order: { createdAt: 'DESC' },
    });

    return sessions.map((s) => ({
      id: s.id,
      organizationId: s.organizationId,
      surfaceLabel: s.surfaceLabel,
      lastUsedAt: s.lastUsedAt ? s.lastUsedAt.toISOString() : null,
      createdAt: s.createdAt.toISOString(),
    }));
  }

  // -------------------------------------------------------------------------
  // GET /me/agent-actions
  // -------------------------------------------------------------------------

  /**
   * Returns the caller's recent agent-driven actions (mutations) from the
   * audit log, newest first, capped at 50. Each row is resolved to the
   * surface label of the session that performed it — including revoked
   * sessions, since audit history outlives the session.
   */
  @Get('me/agent-actions')
  async listAgentActions(@Req() req: Request): Promise<AgentActionDto[]> {
    const user = (req as unknown as { user?: UserEntity }).user;
    if (!user?.id) {
      throw new UnauthorizedException('No authenticated user on request');
    }

    const rows = await this.auditRepo.find({
      where: { userId: user.id },
      order: { createdAt: 'DESC' },
      take: 50,
    });

    const sessionIds = [...new Set(rows.map((r) => r.sessionId))];
    const sessions = sessionIds.length
      ? await this.sessionRepo.find({ where: { id: In(sessionIds) } })
      : [];
    const labelById = new Map(sessions.map((s) => [s.id, s.surfaceLabel]));

    return rows.map((r) => ({
      id: r.id,
      sessionId: r.sessionId,
      agentLabel: labelById.get(r.sessionId) ?? 'Unknown agent',
      organizationId: r.organizationId,
      action: r.action,
      targetRef: r.targetRef,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  // -------------------------------------------------------------------------
  // POST /me/oauth-sessions/:id/revoke
  // -------------------------------------------------------------------------

  /**
   * Revokes a single OAuth session by id (per-device disconnect).
   *
   * Ownership is asserted before revocation. Returns 404 if the session does
   * not exist OR belongs to a different user — no existence leak.
   * Idempotent: already-revoked sessions return 200 without calling the service.
   */
  @Post('me/oauth-sessions/:id/revoke')
  @HttpCode(HttpStatus.OK)
  async revokeSession(
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    const user = (req as unknown as { user?: UserEntity }).user;
    if (!user?.id) {
      throw new UnauthorizedException('No authenticated user on request');
    }

    // Ownership check — load without filtering revokedAt so already-revoked
    // sessions still return 200 (idempotent) rather than 404.
    const session = await this.sessionRepo.findOne({
      where: { id, ownerUserId: user.id },
    });

    if (!session) {
      // 404 regardless of whether the session belongs to a different user —
      // don't leak existence information.
      throw new NotFoundException('Session not found');
    }

    if (session.revokedAt !== null) {
      // Already revoked — idempotent 200.
      return;
    }

    await this.oauthService.revokeSession(id, 'user');
  }
}
