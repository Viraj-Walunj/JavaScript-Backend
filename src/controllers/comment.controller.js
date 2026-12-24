import mongoose, { isValidObjectId } from "mongoose";
import { Comment } from "../models/comment.model.js";
import { Video } from "../models/video.model.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

// Controller to fetch a paginated list of comments for a specific video
const getVideoComments = asyncHandler(async (req, res) => {
  //TODO: get all comments for a video
  //1. Get videoId and pagination parameters
  const { videoId } = req.params;
  const { page = 1, limit = 10 } = req.query;

  //2.Validate videoId (24-character MongoDB ObjectId)
  if (!isValidObjectId(videoId)) {
    throw new ApiError(400, "Invalid videoId");
  }

  //3.(optional) check weather video exist
  const video = await Video.findById(videoId);

  if (!video) {
    throw new ApiError(404, "Video not found");
  }

  //4. Convert and validate pagination parameters
  const pageNumber = Number(page);
  const limitNumber = Number(limit);

  if (
    !Number.isInteger(pageNumber) ||
    !Number.isInteger(limitNumber) ||
    pageNumber < 1 ||
    limitNumber < 1 ||
    limitNumber > 100
  ) {
    throw new ApiError(400, "Invalid pagination parameters");
  }

  //5. define aggregation pipeline
  const commentAggregate = Comment.aggregate([
    {
      $match: {
        video: new mongoose.Types.ObjectId(videoId),
      },
    },
    {
      $lookup: {
        from: "users",
        localField: "owner",
        foreignField: "_id",
        as: "owner",
        pipeline: [
          {
            $project: {
              fullName: 1,
              username: 1,
              avatar: 1,
            },
          },
        ],
      },
    },
    {
      $unwind: "$owner", // Convert the "owner" single-element array from $lookup into a plain object
    },
    {
      $sort: {
        // Sort comments in descending order so the newest comments appear first
        createdAt: -1,
      },
    },
    {
      $project: {
        content: 1,
        createdAt: 1,
        owner: 1,
      },
    },
  ]);

  //6. Configure pagination
  const options = {
    page: pageNumber,
    limit: limitNumber,
    customLabels: {
      docs: "comments", // rename the default "docs" array to "comments"
    },
  };

  //7. Execute aggregation with pagination via mongoose-aggregate-paginate-v2
  const result = await Comment.aggregatePaginate(commentAggregate, options);

  //8. Return response
  return res
    .status(200)
    .json(new ApiResponse(200, result, "Video comments fetched successfully"));
});

const addComment = asyncHandler(async (req, res) => {
  //TODO: add a comment to a video
  //1. Get videoId, content and logged-in user ID
  const { videoId } = req.params;
  const { content } = req.body;
  const userId = req.user?._id; // Extract the logged-in user's ID attached by verifyJWT middleware

  if (!userId) {
    throw new ApiError(401, "Unauthorized request");
  }

  //2. Validate videoId is a valid MongoDB ObjectId
  if (!isValidObjectId(videoId)) {
    throw new ApiError(400, "Invalid videoId");
  }

  //3. Validate comment content (Ensure content is a non-empty string after trimming whitespace)
  if (typeof content !== "string" || !content.trim()) {
    throw new ApiError(400, "Content is required");
  }

  //4. Check whether the video exists before adding a comment
  const video = await Video.findById(videoId);
  if (!video) {
    throw new ApiError(404, "Video not found");
  }

  //5. Create comment
  const comment = await Comment.create({
    content: content.trim(),
    video: videoId,
    owner: userId,
  });

  if (!comment) {
    throw new ApiError(500, "Unable to create comment");
  }

  //6. Return response
  return res
    .status(201)
    .json(new ApiResponse(201, comment, "Comment created successfully"));
});

const updateComment = asyncHandler(async (req, res) => {
  //TODO: update a comment
  //1. Get commentID, content and logged-in user ID
  const { commentId } = req.params; // Extract commentId from route parameters (/comments/c/:commentId)
  const { content } = req.body;
  const userId = req.user?._id;

  if (!userId) {
    throw new ApiError(401, "Unauthorized request");
  }

  //2. Validate commentId is a valid MongoDB ObjectId
  if (!isValidObjectId(commentId)) {
    throw new ApiError(400, "Invalid commentId");
  }

  //3. Validate content (Ensure updated content is a non-empty string after trimming whitespace)
  if (typeof content !== "string" || !content.trim()) {
    throw new ApiError(400, "Content is required");
  }

  //4.Find comment
  const comment = await Comment.findById(commentId);

  if (!comment) {
    throw new ApiError(404, "Comment not found");
  }

  //5. Verify comment ownership
  if (comment.owner.toString() !== userId.toString()) {
    throw new ApiError(403, "You are not authorized to update this comment");
  }

  //6. Update comment
  const updatedComment = await Comment.findByIdAndUpdate(
    commentId,
    {
      $set: { content: content.trim() },
    },
    {
      new: true, // Return the modified document rather than the original
      runValidators: true, // Enforce Mongoose schema validation rules on update
    }
  );

  if (!updatedComment) {
    throw new ApiError(500, "Unable to update comment");
  }

  //7. Return response
  return res
    .status(200)
    .json(new ApiResponse(200, updatedComment, "Comment updated successfully"));
});

const deleteComment = asyncHandler(async (req, res) => {
  //TODO: delete a comment
  //1. Get commentId and logged-in user ID
  const { commentId } = req.params; // Extract commentId from route parameters (/comments/c/:commentId)
  const userId = req.user?._id; // Extract the logged-in user's ID attached by verifyJWT middleware

  if (!userId) {
    throw new ApiError(401, "Unauthorized request");
  }

  //2. Validate commentId is a valid MongoDB ObjectId
  if (!isValidObjectId(commentId)) {
    throw new ApiError(400, "Invalid commentId");
  }

  //3. Find comment
  const comment = await Comment.findById(commentId);

  if (!comment) {
    throw new ApiError(404, "Comment not found");
  }

  //4. Verify comment ownership
  if (comment.owner.toString() !== userId.toString()) {
    throw new ApiError(403, "You are not authorized to delete this comment");
  }

  //5. Delete comment
  const deletedComment = await Comment.findByIdAndDelete(commentId);

  if (!deletedComment) {
    throw new ApiError(500, "Unable to delete comment");
  }

  //6. Return response
  return res
    .status(200)
    .json(new ApiResponse(200, deletedComment, "Comment deleted successfully"));
});

export { getVideoComments, addComment, updateComment, deleteComment };
