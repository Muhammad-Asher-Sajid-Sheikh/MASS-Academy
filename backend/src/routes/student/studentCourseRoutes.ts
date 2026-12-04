import { Router } from "express";
import {
  createStudentCourse,
  getAllStudentCourses,
  getStudentCourseById,
  updateStudentCourse,
  deleteStudentCourse,
} from "../../controller/student/studentCourseController"; // Adjust path to match your folder structure

const router = Router();

router.post("/", createStudentCourse);
router.get("/", getAllStudentCourses);
router.get("/:id", getStudentCourseById);
router.patch("/:id", updateStudentCourse);
router.delete("/:id", deleteStudentCourse);

export default router;