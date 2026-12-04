import { type Request, type Response } from "express";
import jwt from "jsonwebtoken";
import {
  PrismaClient,
  AuditActionType,
  FormSubmissionStatus,
} from "../../generated/client.js"; // Adjust import path to your Prisma client
import { PrismaPg } from "@prisma/adapter-pg";
import { createAuditLog } from "../../utils/Audit.js";

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: process.env.DATABASE_URL,
  }),
});

interface AccessTokenPayload extends jwt.JwtPayload {
  id?: string;
  userId?: string;
}

const getAccessToken = (req: Request): string => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new Error("Access token is required");
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    throw new Error("Access token is required");
  }

  return token;
};

const getUserId = (accessToken: string): string => {
  const secret = process.env.ACCESS_TOKEN_SECRET;

  if (!secret) {
    throw new Error("ACCESS_TOKEN_SECRET is not configured");
  }

  const decoded = jwt.verify(accessToken, secret) as AccessTokenPayload;
  const userId = decoded.id ?? decoded.userId;

  if (!userId) {
    throw new Error("User ID not found in access token");
  }

  return userId;
};

const getOptionalUserId = (req: Request): string | undefined => {
  try {
    const token = getAccessToken(req);
    return getUserId(token);
  } catch {
    return undefined;
  }
};

const getParamId = (req: Request): string => {
  const { id } = req.params;
  if (typeof id !== "string" || !id.trim()) {
    throw new Error("Invalid record ID");
  }
  return id;
};

const normalizeStatus = (raw: unknown): FormSubmissionStatus | undefined => {
  if (typeof raw !== "string") return undefined;
  const normalized = raw.trim().toUpperCase().replace(/\s+/g, "_");
  if (normalized === "CONFIRM_LEAD" || normalized === "CONFIRMED_LEAD") {
    return FormSubmissionStatus.CONFIRMED_LEAD;
  }
  if (normalized === "LEAD") {
    return FormSubmissionStatus.LEAD;
  }
  if (normalized === "OPPORTUNITY") {
    return FormSubmissionStatus.OPPORTUNITY;
  }
  return undefined;
};

const logFormSubmissionActivity = async (
  req: Request,
  actionType: AuditActionType,
  actionDetails: string,
  performedBy?: string
) => {
  try {
    await createAuditLog({
      req,
      actionType,
      actionDetails,
      ...(performedBy !== undefined ? { performedBy } : {}),
    });
  } catch (error) {
    console.error("FormSubmission audit logging failed:", error);
  }
};

// Public (or authenticated admin) form submission
export const createFormSubmission = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = getOptionalUserId(req);
    const { fullName, email, phone, formType, message, notes, status, courseId } = req.body;

    if (!fullName || !email || !phone) {
      res.status(400).json({ message: "fullName, email, and phone are required" });
      return;
    }

    let resolvedCourseId: string | null = null;
    if (courseId !== undefined && courseId !== null && String(courseId).trim() !== "") {
      const targetCourseId = String(courseId).trim();
      const course = await prisma.course.findUnique({ where: { id: targetCourseId } });
      if (!course) {
        res.status(404).json({ message: "Referenced course not found" });
        return;
      }
      resolvedCourseId = course.id;
    }

    let resolvedStatus: FormSubmissionStatus = FormSubmissionStatus.LEAD;
    if (status !== undefined) {
      const parsed = normalizeStatus(status);
      if (!parsed) {
        res.status(400).json({
          message: "Invalid status. Allowed values: LEAD, CONFIRMED_LEAD, OPPORTUNITY",
        });
        return;
      }
      resolvedStatus = parsed;
    }

    const submission = await prisma.formSubmission.create({
      data: {
        fullName: String(fullName).trim(),
        email: String(email).trim().toLowerCase(),
        phone: String(phone).trim(),
        formType: formType ? String(formType).trim().toUpperCase() : "COURSE_REGISTRATION",
        message: message ?? null,
        notes: notes ?? null,
        status: resolvedStatus,
        courseId: resolvedCourseId,
      },
      include: {
        course: true,
      },
    });

    await logFormSubmissionActivity(
      req,
      AuditActionType.CREATE,
      `Created form submission ${submission.id} for ${submission.fullName} (${submission.status})`,
      userId
    );

    res.status(201).json({ data: submission });
  } catch (error: any) {
    if (error?.code === "P2003") {
      res.status(400).json({ message: "Invalid courseId foreign key reference" });
      return;
    }
    console.error("createFormSubmission error:", error);
    res.status(500).json({ message: "Failed to submit form" });
  }
};

export const getAllFormSubmissions = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);

    const statusFilter = normalizeStatus(req.query.status);

    const submissions = await prisma.formSubmission.findMany({
      ...(statusFilter ? { where: { status: statusFilter } } : {}),
      include: {
        course: true,
      },
      orderBy: { createdAt: "desc" },
    });

    await logFormSubmissionActivity(
      req,
      AuditActionType.READ,
      `Fetched form submissions (count: ${submissions.length})`,
      userId
    );

    res.status(200).json({ data: submissions });
  } catch (error: any) {
    if (
      error?.message === "Access token is required" ||
      error?.message === "ACCESS_TOKEN_SECRET is not configured" ||
      error?.message === "User ID not found in access token"
    ) {
      res.status(401).json({ message: error.message });
      return;
    }
    console.error("getAllFormSubmissions error:", error);
    res.status(500).json({ message: "Failed to fetch form submissions" });
  }
};

export const getFormSubmissionById = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);
    const id = getParamId(req);

    const submission = await prisma.formSubmission.findUnique({
      where: { id },
      include: {
        course: true,
      },
    });

    if (!submission) {
      res.status(404).json({ message: "Form submission not found" });
      return;
    }

    await logFormSubmissionActivity(
      req,
      AuditActionType.READ,
      `Fetched form submission ${submission.id}`,
      userId
    );

    res.status(200).json({ data: submission });
  } catch (error: any) {
    if (error?.message === "Invalid record ID") {
      res.status(400).json({ message: error.message });
      return;
    }
    if (
      error?.message === "Access token is required" ||
      error?.message === "ACCESS_TOKEN_SECRET is not configured" ||
      error?.message === "User ID not found in access token"
    ) {
      res.status(401).json({ message: error.message });
      return;
    }
    console.error("getFormSubmissionById error:", error);
    res.status(500).json({ message: "Failed to fetch form submission" });
  }
};

export const updateFormSubmission = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);
    const id = getParamId(req);

    const existing = await prisma.formSubmission.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ message: "Form submission not found" });
      return;
    }

    const { fullName, email, phone, formType, message, notes, status, courseId } = req.body;

    let parsedStatus: FormSubmissionStatus | undefined;
    if (status !== undefined) {
      parsedStatus = normalizeStatus(status);
      if (!parsedStatus) {
        res.status(400).json({
          message: "Invalid status. Allowed values: LEAD, CONFIRMED_LEAD, OPPORTUNITY",
        });
        return;
      }
    }

    if (courseId !== undefined && courseId !== null && String(courseId).trim() !== "") {
      const course = await prisma.course.findUnique({
        where: { id: String(courseId).trim() },
      });
      if (!course) {
        res.status(404).json({ message: "Referenced course not found" });
        return;
      }
    }

    const updated = await prisma.formSubmission.update({
      where: { id },
      data: {
        ...(fullName !== undefined && { fullName: String(fullName).trim() }),
        ...(email !== undefined && { email: String(email).trim().toLowerCase() }),
        ...(phone !== undefined && { phone: String(phone).trim() }),
        ...(formType !== undefined && { formType: String(formType).trim().toUpperCase() }),
        ...(message !== undefined && { message }),
        ...(notes !== undefined && { notes }),
        ...(parsedStatus !== undefined && { status: parsedStatus }),
        ...(courseId !== undefined && {
          courseId: courseId === null || String(courseId).trim() === "" ? null : String(courseId).trim(),
        }),
      },
      include: {
        course: true,
      },
    });

    await logFormSubmissionActivity(
      req,
      AuditActionType.UPDATE,
      `Updated form submission ${updated.id} (status: ${updated.status})`,
      userId
    );

    res.status(200).json({ data: updated });
  } catch (error: any) {
    if (error?.code === "P2003") {
      res.status(400).json({ message: "Invalid courseId foreign key reference" });
      return;
    }
    if (error?.message === "Invalid record ID") {
      res.status(400).json({ message: error.message });
      return;
    }
    if (
      error?.message === "Access token is required" ||
      error?.message === "ACCESS_TOKEN_SECRET is not configured" ||
      error?.message === "User ID not found in access token"
    ) {
      res.status(401).json({ message: error.message });
      return;
    }
    console.error("updateFormSubmission error:", error);
    res.status(500).json({ message: "Failed to update form submission" });
  }
};

export const deleteFormSubmission = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);
    const id = getParamId(req);

    const existing = await prisma.formSubmission.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ message: "Form submission not found" });
      return;
    }

    await prisma.formSubmission.delete({
      where: { id },
    });

    await logFormSubmissionActivity(
      req,
      AuditActionType.DELETE,
      `Deleted form submission ${id} (${existing.email})`,
      userId
    );

    res.status(200).json({ message: "Form submission deleted successfully" });
  } catch (error: any) {
    if (error?.message === "Invalid record ID") {
      res.status(400).json({ message: error.message });
      return;
    }
    if (
      error?.message === "Access token is required" ||
      error?.message === "ACCESS_TOKEN_SECRET is not configured" ||
      error?.message === "User ID not found in access token"
    ) {
      res.status(401).json({ message: error.message });
      return;
    }
    console.error("deleteFormSubmission error:", error);
    res.status(500).json({ message: "Failed to delete form submission" });
  }
};