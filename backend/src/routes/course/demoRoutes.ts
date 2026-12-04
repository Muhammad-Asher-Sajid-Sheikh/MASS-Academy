import { Router } from "express";
import {
  createDemo,
  getAllDemos,
  getDemoById,
  updateDemo,
  deleteDemo,
  enrollStudentFromDemo,
} from "../../controller/course/demoController"; // Adjust path to match your folder structure

const router = Router();

router.post("/:id/enroll", enrollStudentFromDemo);
router.post("/", createDemo);
router.get("/", getAllDemos);
router.get("/:id", getDemoById);
router.patch("/:id", updateDemo);
router.delete("/:id", deleteDemo);

export default router;