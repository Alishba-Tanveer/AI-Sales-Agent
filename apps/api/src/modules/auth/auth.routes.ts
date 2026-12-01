import { Router } from "express";
import { AuthRepository } from "./auth.repository";
import { AuthService } from "./auth.service";
import { AuthController } from "./auth.controller";
import { requireAuth } from "../../middleware/auth";
import { authLimiter, codeLimiter } from "../../middleware/rate-limit";

const authRepository = new AuthRepository();
const authService = new AuthService(authRepository);
const authController = new AuthController(authService);

const router = Router();

router.post("/register", authLimiter, authController.register);
router.post("/login", authLimiter, authController.login);
router.post("/restore-account", authLimiter, authController.restoreAccount);
router.post("/forgot-password", codeLimiter, authController.forgotPassword);
router.post("/verify-otp", codeLimiter, authController.verifyOtp);
router.post("/reset-password", codeLimiter, authController.resetPassword);
router.post("/change-password", requireAuth, authController.changePassword);
router.post("/logout-others", requireAuth, authController.logoutOthers);
router.post("/logout", requireAuth, authController.logout);

export const authRoutes = router;