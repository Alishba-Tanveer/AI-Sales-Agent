import express from "express";
import cors from "cors";
import helmet from "helmet";
import path from "node:path";
import { env } from "./config/env";
import { errorHandler } from "./middleware/error-handler";
import { authRoutes } from "./modules/auth/auth.routes";
import { onboardingRoutes } from "./modules/onboarding/onboarding.routes";
import { usersRoutes } from "./modules/users/users.routes";
import { teamRoutes } from "./modules/team/team.routes";
import { settingsRoutes } from "./modules/settings/settings.routes";
import { linkedinRoutes } from "./modules/linkedin/linkedin.routes";
import { activityRoutes } from "./modules/activity/activity.routes";
import { notificationsRoutes } from "./modules/notifications/notifications.routes";
import { analyticsRoutes } from "./modules/analytics/analytics.routes";
import { leadsRoutes } from "./modules/leads/leads.routes";
import { inboxRoutes } from "./modules/inbox/inbox.routes";
import { opportunitiesRoutes } from "./modules/opportunities/opportunities.routes";
import { mailboxRoutes } from "./modules/mailbox/mailbox.routes";

const app = express();

// Behind a hosting proxy (Render, Railway, Vercel...) the real visitor address is in X-Forwarded-For; rate limits need it.
app.set("trust proxy", 1);

app.use(helmet());
app.use(cors({ origin: env.WEB_URL }));
app.use(express.json({ limit: "4mb" }));

// Generated topic videos are intended for playback/export in the web client.
const videoStorage = path.resolve(env.VIDEO_STORAGE_DIR || path.join(process.cwd(), "uploads", "linkedin-videos"));
app.use("/media", cors({ origin: env.WEB_URL }), (req, res, next) => {
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  next();
}, express.static(videoStorage, { index: false, dotfiles: "deny", maxAge: "1h" }));

app.get("/api/health", (_req, res) => {
  res.status(200).json({
    status: "ok",
    service: "ai-sales-agent-api",
  });
});

// API routes
app.use("/api/auth", authRoutes);
app.use("/api/onboarding", onboardingRoutes);
app.use("/api/users", usersRoutes);
app.use("/api/team", teamRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/linkedin", linkedinRoutes);
app.use("/api/activity", activityRoutes);
app.use("/api/notifications", notificationsRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/leads", leadsRoutes);
app.use("/api/inbox", inboxRoutes);
app.use("/api/opportunities", opportunitiesRoutes);
app.use("/api/mailbox", mailboxRoutes);

app.use(errorHandler);

export default app;
