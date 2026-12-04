import { Router } from "express";
import {
  getAllFormSubmissions,
  getFormSubmissionById,
  updateFormSubmission,
  deleteFormSubmission,
} from "../../controller/formSubmission/formController";

const router = Router();

router.get("/", getAllFormSubmissions);
router.get("/:id", getFormSubmissionById);
router.patch("/:id", updateFormSubmission);
router.delete("/:id", deleteFormSubmission);

export default router;