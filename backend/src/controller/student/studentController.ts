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

const getParamId = (req: Request): string => {
  const { id } = req.params;
  if (typeof id !== "string" || !id.trim()) {
    throw new Error("Invalid record ID");
  }
  return id;
};

const logStudentActivity = async (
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
    console.error("Student audit logging failed:", error);
  }
};

const splitFullName = (fullName: string): { firstName: string; lastName: string } => {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return { firstName: "Student", lastName: "User" };
  }
  if (parts.length === 1) {
    return { firstName: parts[0]!, lastName: "" };
  }
  return {
    firstName: parts[0]!,
    lastName: parts.slice(1).join(" "),
  };
};

export const createStudent = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);

    const {
      firstName,
      lastName,
      email,
      phone,
      address,
      dateOfBirth,
      notes,
      isActive,
      formSubmissionId,
    } = req.body;

    if (!firstName || !email) {
      res.status(400).json({ message: "firstName and email are required" });
      return;
    }

    let resolvedSubmissionId: string | null = null;
    if (
      formSubmissionId !== undefined &&
      formSubmissionId !== null &&
      String(formSubmissionId).trim() !== ""
    ) {
      const submission = await prisma.formSubmission.findUnique({
        where: { id: String(formSubmissionId).trim() },
      });
      if (!submission) {
        res.status(404).json({ message: "Referenced form submission not found" });
        return;
      }
      resolvedSubmissionId = submission.id;
    }

    const student = await prisma.student.create({
      data: {
        firstName: String(firstName).trim(),
        lastName: lastName !== undefined ? String(lastName).trim() : "",
        email: String(email).trim().toLowerCase(),
        phone: phone ?? null,
        address: address ?? null,
        dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
        notes: notes ?? null,
        isActive: typeof isActive === "boolean" ? isActive : true,
        formSubmissionId: resolvedSubmissionId,
      },
      include: {
        enrollments: {
          include: { course: true },
        },
      },
    });

    await logStudentActivity(
      req,
      AuditActionType.CREATE,
      `Created student ${student.id} (${student.email})`,
      userId
    );

    res.status(201).json({ data: student });
  } catch (error: any) {
    if (error?.code === "P2002") {
      res.status(409).json({
        message: "A student with this email or formSubmissionId already exists",
      });
      return;
    }
    if (error?.code === "P2003") {
      res.status(400).json({ message: "Invalid foreign key reference" });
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
    console.error("createStudent error:", error);
    res.status(500).json({ message: "Failed to create student" });
  }
};

export const getAllStudents = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);

    const students = await prisma.student.findMany({
      include: {
        enrollments: {
          include: { course: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    await logStudentActivity(
      req,
      AuditActionType.READ,
      `Fetched all students (count: ${students.length})`,
      userId
    );

    res.status(200).json({ data: students });
  } catch (error: any) {
    if (
      error?.message === "Access token is required" ||
      error?.message === "ACCESS_TOKEN_SECRET is not configured" ||
      error?.message === "User ID not found in access token"
    ) {
      res.status(401).json({ message: error.message });
      return;
    }
    console.error("getAllStudents error:", error);
    res.status(500).json({ message: "Failed to fetch students" });
  }
};

export const getStudentById = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);
    const id = getParamId(req);

    const student = await prisma.student.findUnique({
      where: { id },
      include: {
        enrollments: {
          include: { course: true },
        },
        formSubmission: true,
      },
    });

    if (!student) {
      res.status(404).json({ message: "Student not found" });
      return;
    }

    await logStudentActivity(
      req,
      AuditActionType.READ,
      `Fetched student ${student.id}`,
      userId
    );

    res.status(200).json({ data: student });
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
    console.error("getStudentById error:", error);
    res.status(500).json({ message: "Failed to fetch student" });
  }
};

export const updateStudent = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);
    const id = getParamId(req);

    const existing = await prisma.student.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ message: "Student not found" });
      return;
    }

    const {
      firstName,
      lastName,
      email,
      phone,
      address,
      dateOfBirth,
      notes,
      isActive,
    } = req.body;

    const updated = await prisma.student.update({
      where: { id },
      data: {
        ...(firstName !== undefined && { firstName: String(firstName).trim() }),
        ...(lastName !== undefined && { lastName: String(lastName).trim() }),
        ...(email !== undefined && { email: String(email).trim().toLowerCase() }),
        ...(phone !== undefined && { phone }),
        ...(address !== undefined && { address }),
        ...(dateOfBirth !== undefined && {
          dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
        }),
        ...(notes !== undefined && { notes }),
        ...(typeof isActive === "boolean" && { isActive }),
      },
      include: {
        enrollments: {
          include: { course: true },
        },
      },
    });

    await logStudentActivity(
      req,
      AuditActionType.UPDATE,
      `Updated student ${updated.id}`,
      userId
    );

    res.status(200).json({ data: updated });
  } catch (error: any) {
    if (error?.code === "P2002") {
      res.status(409).json({ message: "A student with this email already exists" });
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
    console.error("updateStudent error:", error);
    res.status(500).json({ message: "Failed to update student" });
  }
};

export const deleteStudent = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);
    const id = getParamId(req);

    const existing = await prisma.student.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ message: "Student not found" });
      return;
    }

    await prisma.student.delete({
      where: { id },
    });

    await logStudentActivity(
      req,
      AuditActionType.DELETE,
      `Deleted student ${id} (${existing.email})`,
      userId
    );

    res.status(200).json({ message: "Student deleted successfully" });
  } catch (error: any) {
    if (error?.code === "P2003") {
      res.status(409).json({ message: "Cannot delete student while dependent records exist" });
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
    console.error("deleteStudent error:", error);
    res.status(500).json({ message: "Failed to delete student" });
  }
};

// Convert a FormSubmission lead into a Student, mark submission as ENROLLED, and optionally enroll in a course
export const convertLeadToStudent = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);

    const {
      formSubmissionId,
      firstName,
      lastName,
      phone,
      address,
      dateOfBirth,
      notes,
      courseId,
    } = req.body;

    if (!formSubmissionId || typeof formSubmissionId !== "string" || !formSubmissionId.trim()) {
      res.status(400).json({ message: "formSubmissionId is required" });
      return;
    }

    const submissionId = formSubmissionId.trim();
    const submission = await prisma.formSubmission.findUnique({
      where: { id: submissionId },
      include: { student: true },
    });

    if (!submission) {
      res.status(404).json({ message: "Form submission lead not found" });
      return;
    }

    if (submission.student) {
      res.status(409).json({
        message: "This form submission has already been converted to a student",
        studentId: submission.student.id,
      });
      return;
    }

    const effectiveCourseId =
      courseId !== undefined && courseId !== null && String(courseId).trim() !== ""
        ? String(courseId).trim()
        : submission.courseId;

    if (effectiveCourseId) {
      const course = await prisma.course.findUnique({ where: { id: effectiveCourseId } });
      if (!course) {
        res.status(404).json({ message: "Referenced course not found" });
        return;
      }
    }

    const parsedName = splitFullName(submission.fullName);
    const finalFirstName =
      firstName !== undefined && String(firstName).trim() !== ""
        ? String(firstName).trim()
        : parsedName.firstName;
    const finalLastName =
      lastName !== undefined ? String(lastName).trim() : parsedName.lastName;

    const result = await prisma.$transaction(async (tx) => {
      const student = await tx.student.create({
        data: {
          firstName: finalFirstName,
          lastName: finalLastName,
          email: submission.email.trim().toLowerCase(),
          phone: phone !== undefined ? phone : submission.phone,
          address: address ?? null,
          dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
          notes: notes !== undefined ? notes : submission.notes,
          formSubmissionId: submission.id,
        },
      });

      let enrollment = null;
      if (effectiveCourseId) {
        enrollment = await tx.studentCourse.create({
          data: {
            studentId: student.id,
            courseId: effectiveCourseId,
            status: "ACTIVE",
          },
          include: {
            course: true,
          },
        });
      }

      const updatedSubmission = await tx.formSubmission.update({
        where: { id: submission.id },
        data: {
          status: FormSubmissionStatus.ENROLLED,
        },
      });

      return { student, enrollment, submission: updatedSubmission };
    });

    await logStudentActivity(
      req,
      AuditActionType.CREATE,
      `Converted form submission ${submission.id} into student ${result.student.id} and marked submission as ENROLLED`,
      userId
    );

    res.status(201).json({ data: result });
  } catch (error: any) {
    if (error?.code === "P2002") {
      res.status(409).json({
        message: "A student with this email or formSubmissionId already exists",
      });
      return;
    }
    if (error?.code === "P2003") {
      res.status(400).json({ message: "Invalid foreign key reference" });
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
    console.error("convertLeadToStudent error:", error);
    res.status(500).json({ message: "Failed to convert lead to student" });
  }
};