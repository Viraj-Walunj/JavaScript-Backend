import mongoose, { isValidObjectId } from "mongoose";
import { Tweet } from "../models/tweet.model.js";
import { User } from "../models/user.model.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { Like } from "../models/like.model.js";

// 1. CREATE TWEET
const createTweet = asyncHandler(async (req, res) => {
  //TODO: create tweet
  // Get the tweet content from the request body.
  const { content } = req.body;

  // Get the logged-in user's ID from the authentication middleware.
  const userId = req.user?._id;

  // Make sure the user is logged in.
  if (!userId) {
    throw new ApiError(401, "User is not authenticated");
  }

  //Validate content: it must be a non-empty string.
  if (typeof content !== "string" || !content.trim()) {
    throw new ApiError(400, "Tweet content is required");
  }

  // Create a new tweet and associate it with the logged-in user.
  const tweet = await Tweet.create({
    content: content.trim(),
    owner: userId,
  });

  // Check whether the tweet was created successfully.
  if (!tweet) {
    throw new ApiError(500, "Unable to create tweet");
  }

  // Send the newly created tweet as the response.
  return res
    .status(201)
    .json(new ApiResponse(201, tweet, "Tweet created successfully"));
});

// 2. GET ALL TWEETS OF A PARTICULAR USER
const getUserTweets = asyncHandler(async (req, res) => {
  // TODO: get user tweets

  // Get the user ID from the URL parameters.
  const { userId } = req.params;

  // Get the logged-in user's ID.
  // This is used to check whether the current user liked each tweet.
  const currentUserId = req.user?._id;

  // Validate the user ID received from the URL.
  if (!isValidObjectId(userId)) {
    throw new ApiError(400, "Invalid user ID");
  }

  // Convert the URL userId into a MongoDB ObjectId.
  const ownerId = new mongoose.Types.ObjectId(userId);

  // Check whether the requested user exists.
  const userExists = await User.exists({ _id: ownerId });
  if (!userExists) {
    throw new ApiError(404, "User not found");
  }

  // Convert the logged-in user's ID into an ObjectId.
  const loggedInUserId = currentUserId
    ? new mongoose.Types.ObjectId(currentUserId)
    : null;

  // Aggregate all tweets belonging to the requested user.
  const tweets = await Tweet.aggregate([
    {
      // Find tweets created by the requested user.
      $match: {
        owner: ownerId,
      },
    },

    {
      // Get the owner's details from the users collection.
      $lookup: {
        from: "users",
        localField: "owner",
        foreignField: "_id",
        as: "owner",
        pipeline: [
          {
            // Return only the required user details.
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
      // Convert the owner array into a single owner object.
      $addFields: {
        owner: { $first: "$owner" },
      },
    },

    {
      // Find all likes associated with this tweet.
      $lookup: {
        from: "likes",
        localField: "_id",
        foreignField: "tweet",
        as: "likes",
        pipeline: [
          {
            // We only need likedBy to calculate isLiked.
            $project: {
              likedBy: 1,
            },
          },
        ],
      },
    },

    {
      // Calculate the total likes and whether the logged-in user liked it.
      $addFields: {
        // Count the number of like documents.
        likesCount: {
          $size: "$likes",
        },

        // Check whether the logged-in user's ID exists in likedBy.
        isLiked: {
          $in: [loggedInUserId, "$likes.likedBy"],
        },
      },
    },

    {
      // Select only the fields we want to send to the frontend.
      $project: {
        content: 1,
        createdAt: 1,
        updatedAt: 1,
        owner: 1,
        likesCount: 1,
        isLiked: 1,
      },
    },

    {
      // Show the newest tweets first.
      $sort: {
        createdAt: -1,
      },
    },
  ]);

  // If the user has not created any tweets, return an empty array.
  if (tweets.length === 0) {
    return res
      .status(200)
      .json(new ApiResponse(200, [], "No tweets found for this user"));
  }

  // Return all tweets belonging to the requested user.
  return res
    .status(200)
    .json(new ApiResponse(200, tweets, "User tweets fetched successfully"));
});

// 3. UPDATE TWEET
const updateTweet = asyncHandler(async (req, res) => {
  //TODO: update tweet

  // Get the tweet ID from the URL.
  const { tweetId } = req.params;

  // Get the updated content from the request body.
  const { content } = req.body;

  // Validate the tweet ID.
  if (!isValidObjectId(tweetId)) {
    throw new ApiError(400, "Invalid tweet ID");
  }

  // Validate the new tweet content.
  if (typeof content !== "string" || !content.trim()) {
    throw new ApiError(400, "Tweet content is required");
  }

  // Find the tweet in the database.
  const tweet = await Tweet.findById(tweetId);

  // Check whether the tweet exists.
  if (!tweet) {
    throw new ApiError(404, "Tweet not found");
  }

  // Make sure the user is authenticated.
  if (!req.user?._id) {
    throw new ApiError(401, "User is not authenticated");
  }

  // Check whether the logged-in user owns this tweet.
  if (tweet.owner.toString() !== req.user?._id.toString()) {
    throw new ApiError(403, "You are not authorized to update this tweet");
  }

  // Update the tweet content.
  const updatedTweet = await Tweet.findByIdAndUpdate(
    tweetId,
    {
      $set: {
        content: content.trim(),
      },
    },
    {
      new: true, // Return the updated document.
      runValidators: true, // Run schema validation before updating.
    }
  );

  // Check whether the update was successful.
  if (!updatedTweet) {
    throw new ApiError(500, "Unable to update tweet");
  }

  // Return the updated tweet.
  return res
    .status(200)
    .json(new ApiResponse(200, updatedTweet, "Tweet updated successfully"));
});

// 4. DELETE TWEET
const deleteTweet = asyncHandler(async (req, res) => {
  //TODO: delete tweet

  // Get the tweet ID from the URL.
  const { tweetId } = req.params;

  // Validate the tweet ID.
  if (!isValidObjectId(tweetId)) {
    throw new ApiError(400, "invalid tweet ID");
  }

  // Find the tweet in the database.
  const tweet = await Tweet.findById(tweetId);

  // Check whether the tweet exists.
  if (!tweet) {
    throw new ApiError(404, "tweet not found");
  }

  // Make sure the user is authenticated.
  if (!req.user?._id) {
    throw new ApiError(401, "User is not authenticated");
  }

  // Only the owner of the tweet can delete it.
  if (tweet.owner.toString() !== req.user?._id.toString()) {
    throw new ApiError(403, "You are not authorized to delete this tweet");
  }

  // Delete the tweet from the database.
  const deletedTweet = await Tweet.findByIdAndDelete(tweetId);

  // Check whether the deletion was successful.
  if (!deletedTweet) {
    throw new ApiError(500, "Unable to delete tweet");
  }

  // Delete all likes associated with this tweet.
  // This prevents orphaned like documents from remaining in the database.
  await Like.deleteMany({
    tweet: tweetId,
  });

  // Return the deleted tweet.
  return res
    .status(200)
    .json(new ApiResponse(200, deletedTweet, "Tweet deleted successfully"));
});

export { createTweet, getUserTweets, updateTweet, deleteTweet };
