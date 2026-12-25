import mongoose, { isValidObjectId } from "mongoose";
import { Like } from "../models/like.model.js";
import { Video } from "../models/video.model.js";
import { Comment } from "../models/comment.model.js";
import { Tweet } from "../models/tweet.model.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

// 1. TOGGLE VIDEO LIKE
const toggleVideoLike = asyncHandler(async (req, res) => {
  // Get the video ID from the URL.
  const { videoId } = req.params;
  //TODO: toggle like on video

  // Get the logged-in user's ID.
  const userId = req.user?._id;

  // Validate the video ID.
  if (!isValidObjectId(videoId)) {
    throw new ApiError(400, "Invalid video ID");
  }

  // Make sure the user is authenticated.
  if (!userId) {
    throw new ApiError(401, "User is not authenticated");
  }

  // Check whether the video actually exists.
  const videoExists = await Video.exists({ _id: videoId });
  if (!videoExists) {
    throw new ApiError(404, "Video not found");
  }

  // Check whether this user has already liked this video.
  const existingLike = await Like.findOne({
    video: videoId,
    likedBy: userId,
  });

  let action;

  if (existingLike) {
    // If a like already exists, remove it (Unlike).
    await Like.findByIdAndDelete(existingLike._id);

    action = "unliked";
  } else {
    // If no like exists, create a new like.
    await Like.create({
      video: videoId,
      likedBy: userId,
    });

    action = "liked";
  }

  // Count the total likes on this video after the operation.
  const likeCount = await Like.countDocuments({
    video: videoId,
  });

  // Return the updated like count and action.
  return res
    .status(200)
    .json(new ApiResponse(200, { likeCount }, `video ${action} successfully`));
});

// 2. TOGGLE COMMENT LIKE
const toggleCommentLike = asyncHandler(async (req, res) => {
  // Get the comment ID from the URL.
  const { commentId } = req.params;
  //TODO: toggle like on comment

  // Get the logged-in user's ID.
  const userId = req.user?._id;

  // Validate the comment ID.
  if (!isValidObjectId(commentId)) {
    throw new ApiError(400, "Invalid comment ID");
  }

  // Make sure the user is authenticated.
  if (!userId) {
    throw new ApiError(401, "User is not authenticated");
  }

  // Check whether the comment actually exists.
  const commentExists = await Comment.exists({ _id: commentId });

  if (!commentExists) {
    throw new ApiError(404, "Comment not found");
  }

  // Check whether this user has already liked this comment.
  const existingLike = await Like.findOne({
    comment: commentId,
    likedBy: userId,
  });

  let action;

  if (existingLike) {
    // Remove the existing like (Unlike).
    await Like.findByIdAndDelete(existingLike._id);

    action = "unliked";
  } else {
    // Create a new like for this comment.
    await Like.create({
      comment: commentId,
      likedBy: userId,
    });

    action = "liked";
  }

  // Count the total likes on this comment.
  const likeCount = await Like.countDocuments({
    comment: commentId,
  });

  return res
    .status(200)
    .json(
      new ApiResponse(200, { likeCount }, `Comment ${action} successfully`)
    );
});

// 3. TOGGLE TWEET LIKE
const toggleTweetLike = asyncHandler(async (req, res) => {
  // Get the tweet ID from the URL.
  const { tweetId } = req.params;
  //TODO: toggle like on tweet

  // Get the logged-in user's ID.
  const userId = req.user?._id;

  // Validate the tweet ID.
  if (!isValidObjectId(tweetId)) {
    throw new ApiError(400, "Invalid tweet ID");
  }

  // Make sure the user is authenticated.
  if (!userId) {
    throw new ApiError(401, "User is not authenticated");
  }

  // Check whether the tweet actually exists.
  const tweetExists = await Tweet.exists({ _id: tweetId });

  if (!tweetExists) {
    throw new ApiError(404, "Tweet not found");
  }

  // Check whether this user has already liked this tweet.
  const existingLike = await Like.findOne({
    tweet: tweetId,
    likedBy: userId,
  });

  let action;

  if (existingLike) {
    // Remove the existing like (Unlike).
    await Like.findByIdAndDelete(existingLike._id);

    action = "unliked";
  } else {
    // Create a new like for this tweet.
    await Like.create({
      tweet: tweetId,
      likedBy: userId,
    });

    action = "liked";
  }

  // Count the total likes on this tweet.
  const likeCount = await Like.countDocuments({
    tweet: tweetId,
  });

  return res
    .status(200)
    .json(new ApiResponse(200, { likeCount }, `Tweet ${action} successfully`));
});

// 4. GET ALL VIDEOS LIKED BY THE LOGGED-IN USER
const getLikedVideos = asyncHandler(async (req, res) => {
  //TODO: toggle like on tweet

  // Get the logged-in user's ID.
  const userId = req.user?._id;

  // Make sure the user is authenticated.
  if (!userId) {
    throw new ApiError(401, "User is not authenticated");
  }

  // Convert the user ID into a MongoDB ObjectId.
  const loggedInUserId = new mongoose.Types.ObjectId(userId);

  const likedVideos = await Like.aggregate([
    {
      // Find only this user's video likes.
      // This excludes likes on comments and tweets.
      $match: {
        likedBy: loggedInUserId,
        video: { $ne: null },
      },
    },
    {
      // Get the actual video details from the videos collection.
      $lookup: {
        from: "videos",
        localField: "video",
        foreignField: "_id",
        as: "video",

        pipeline: [
          {
            // Get the video owner's details.
            $lookup: {
              from: "users",
              localField: "owner",
              foreignField: "_id",
              as: "owner",

              pipeline: [
                {
                  $project: {
                    username: 1,
                    fullName: 1,
                    avatar: 1,
                  },
                },
              ],
            },
          },
          {
            // Convert the owner array into one object.
            $addFields: {
              owner: { $first: "$owner" },
            },
          },
          {
            // Select the video fields we want to return.
            $project: {
              videoFile: 1,
              thumbnail: 1,
              title: 1,
              description: 1,
              views: 1,
              duration: 1,
              createdAt: 1,
              owner: 1,
            },
          },
        ],
      },
    },
    {
      // Convert the video array into a single video object.
      // If a video was deleted, its like will not produce a result.
      $unwind: "$video",
    },
    {
      // Return the video and when the user liked it.
      $project: {
        _id: 0,
        likedAt: "$createdAt",
        video: 1,
      },
    },
    {
      // Show the most recently liked videos first.
      $sort: {
        likedAt: -1,
      },
    },
  ]);

  // Return the liked videos.
  return res
    .status(200)
    .json(
      new ApiResponse(200, { likedVideos }, "Liked videos fetched successfully")
    );
});

export { toggleCommentLike, toggleTweetLike, toggleVideoLike, getLikedVideos };
