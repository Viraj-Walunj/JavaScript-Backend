import mongoose, { isValidObjectId } from "mongoose";
import { Video } from "../models/video.model.js";
import { User } from "../models/user.model.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { uploadOnCloudinary } from "../utils/cloudinary.js";

// A search query may contain special regex characters.
// This function makes sure they are treated as normal text.
const escapeRegex = (value) => {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

const getAllVideos = asyncHandler(async (req, res) => {
  // STEP 1: Get filtering, sorting and pagination values
  const { page = 1, limit = 10, query, sortBy, sortType, userId } = req.query;
  //TODO: get all videos based on query, sort, pagination

  // STEP 2: Convert page and limit into numbers
  const pageNumber = Number(page);
  const limitNumber = Number(limit);

  // Check whether page and limit are valid positive numbers.
  if (
    !Number.isInteger(pageNumber) ||
    !Number.isInteger(limitNumber) ||
    pageNumber < 1 ||
    limitNumber < 1 ||
    limitNumber > 100
  ) {
    throw new ApiError(400, "Invalid page or limit value");
  }

  // STEP 3: Create an empty aggregation pipeline
  const pipeline = [];

  // STEP 4: Show only published videos
  pipeline.push({
    $match: {
      isPublished: true,
    },
  });

  // STEP 5: Search videos using title or description
  if (query !== undefined) {
    if (typeof query !== "string") {
      throw new ApiError(400, "Invalid search query");
    }
    const searchQuery = escapeRegex(query.trim());
    if (searchQuery) {
      pipeline.push({
        $match: {
          $or: [
            {
              title: {
                $regex: searchQuery,
                $options: "i",
              },
            },
            {
              description: {
                $regex: searchQuery,
                $options: "i",
              },
            },
          ],
        },
      });
    }
  }

  // STEP 6: Filter videos by a particular user

  // First validate the userId.
  // Then convert it into MongoDB ObjectId format.
  if (userId) {
    if (!isValidObjectId(userId)) {
      throw new ApiError(400, "Invalid userId");
    }
    pipeline.push({
      $match: {
        owner: new mongoose.Types.ObjectId(userId),
      },
    });
  }

  // STEP 7: Sorting

  // Only allow sorting by these fields.
  // This prevents unexpected fields from being used.
  const allowedSortFields = ["createdAt", "views", "duration", "title"];

  if (sortBy && !allowedSortFields.includes(sortBy)) {
    throw new ApiError(400, "Invalid sortBy");
  }
  const sortByField = sortBy || "createdAt";

  // Check whether sortType is either asc or desc.
  if (sortType && !["asc", "desc"].includes(sortType)) {
    throw new ApiError(400, "invalid sortType. Use asc or desc");
  }

  // asc = 1 means ascending order.
  // desc = -1 means descending order.
  const sortTypeValue = sortType === "asc" ? 1 : -1;

  pipeline.push({
    $sort: {
      [sortByField]: sortTypeValue,
    },
  });

  // STEP 8: Join Video collection with User collection

  // $lookup is similar to JOIN in SQL.
  // It gets the owner details from the users collection.
  pipeline.push({
    $lookup: {
      from: "users",
      localField: "owner", // Field in the Video collection
      foreignField: "_id", // Field in the User collection
      as: "owner",

      // Select only the required user fields.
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
  });

  // STEP 9: Convert owner array into a single object

  // $lookup returns an array, even when there is only one user.
  // $first gets the first element from that array.
  pipeline.push({
    $addFields: {
      owner: {
        $first: "$owner",
      },
    },
  });

  // STEP 10: Select the fields to send in the response
  pipeline.push({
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
  });

  // STEP 11: Create the aggregation query
  const videoAggregate = Video.aggregate(pipeline);

  // STEP 12: Configure pagination
  const options = {
    page: pageNumber,
    limit: limitNumber,
    customLabels: {
      docs: "videos", // Change the default response key "docs" to "videos".
    },
  };

  // STEP 13: Execute aggregation with pagination
  // This requires the aggregatePaginate plugin to be configured in video.model.js.
  const result = await Video.aggregatePaginate(videoAggregate, options);

  // STEP 14: Send the successful response
  return res
    .status(200)
    .json(new ApiResponse(200, result, "Video fetched successfully"));
});

const publishAVideo = asyncHandler(async (req, res) => {
  // STEP 1: Get title and description from request body.
  const { title, description } = req.body;
  //TODO: get video, upload to cloudinary, create video

  // STEP 2: Validate required fields.
  if (
    typeof title !== "string" ||
    typeof description !== "string" ||
    !title?.trim() ||
    !description?.trim()
  ) {
    throw new ApiError(400, "Title and description are required");
  }

  // STEP 3: Get uploaded file paths.

  // req.files contains files uploaded through Multer.
  // [0] gets the first uploaded file.
  // ?. prevents an error if the file field is missing.
  const videoLocalPath = req.files?.videoFile?.[0]?.path;
  const thumbnailLocalPath = req.files?.thumbnail?.[0]?.path;

  // STEP 4: Check whether both files are available.
  if (!videoLocalPath || !thumbnailLocalPath) {
    throw new ApiError(400, "Video file and thumbnail are required");
  }

  // STEP 5: Upload both files to Cloudinary.
  const video = await uploadOnCloudinary(videoLocalPath);
  const thumbnail = await uploadOnCloudinary(thumbnailLocalPath);

  // STEP 6: Check whether uploads were successful.
  if (!video?.secure_url || !thumbnail?.secure_url) {
    throw new ApiError(500, "Error while uploading video or thumbnail");
  }

  // STEP 7: Save video details in MongoDB.
  const newVideo = await Video.create({
    title: title.trim(),
    description: description.trim(),
    videoFile: video.secure_url, // Save the Cloudinary URL, not the local file path.
    thumbnail: thumbnail.secure_url,
    duration: video.duration, // Cloudinary provides the uploaded video's duration.
    owner: req.user._id,
  });

  // STEP 8: Check whether the video was created.
  if (!newVideo) {
    throw new ApiError(500, "Unable to create video");
  }

  // STEP 9: Send success response.
  return res
    .status(201)
    .json(new ApiResponse(201, newVideo, "Video published successfully"));
});

const getVideoById = asyncHandler(async (req, res) => {
  // STEP 1: Get videoId from URL parameters.
  const { videoId } = req.params;
  //TODO: get video by id

  // STEP 2: Validate videoId.
  if (!isValidObjectId(videoId)) {
    throw new ApiError(400, "Invalid videoId");
  }

  // STEP 3: Find the video and its owner details.
  const video = await Video.aggregate([
    // Match the video using its ID.
    // Also make sure that the video is published.
    {
      $match: {
        _id: new mongoose.Types.ObjectId(videoId),
        isPublished: true,
      },
    },
    // Join the users collection to get owner details.
    {
      $lookup: {
        from: "users",
        localField: "owner",
        foreignField: "_id",
        as: "owner",
        // Return only the required owner fields.
        pipeline: [
          {
            $project: {
              username: 1,
              fullName: 1,
              avatar: 1,
              _id: 1,
            },
          },
        ],
      },
    },
    // Convert owner array into a single object.
    {
      $addFields: {
        owner: {
          $first: "$owner",
        },
      },
    },
    // Select the fields required in the response.
    {
      $project: {
        videoFile: 1,
        thumbnail: 1,
        title: 1,
        description: 1,
        views: 1,
        duration: 1,
        createdAt: 1,
        owner: 1,
        isPublished: 1,
      },
    },
  ]);

  // STEP 4: Check whether the video exists.
  if (!video.length) {
    throw new ApiError(404, "Video not found or is not published");
  }

  // STEP 5: Increase the view count.
  // We do this only after confirming the video exists.
  const updatedVideo = await Video.findByIdAndUpdate(
    videoId,
    {
      $inc: { views: 1 }, // $inc increases the views field by 1.
    },
    {
      new: true,
    }
  );
  // Check whether the view count update succeeded.
  if (!updatedVideo) {
    throw new ApiError(500, "Unable to update video views");
  }
  // Update the views value in the video object before sending the response.
  video[0].views = updatedVideo.views;

  // STEP 6: Add video to logged-in user's watch history.

  // This block runs only if a user is logged in.
  if (req.user?._id) {
    await User.findByIdAndUpdate(req.user._id, {
      // $addToSet adds the video only if it isn't
      $addToSet: {
        watchHistory: videoId,
      },
    });
  }

  // STEP 7: Send video details.
  return res
    .status(200)
    .json(new ApiResponse(200, video[0], "Video fetched successfully"));
});

const updateVideo = asyncHandler(async (req, res) => {
  // STEP 1: Get videoId from URL parameters.
  const { videoId } = req.params;
  //TODO: update video details like title, description, thumbnail

  // STEP 2: Get updated details from request body.
  const { title, description } = req.body;

  // req.file is used because only one thumbnail is uploaded.
  const thumbnailLocalPath = req.file?.path;

  // STEP 3: Check whether the user provided anything to update.
  if (title === undefined && description === undefined && !thumbnailLocalPath) {
    throw new ApiError(
      400,
      "At least one field (title, description, or thumbnail) is required"
    );
  }

  // STEP 4: Validate videoId.
  if (!isValidObjectId(videoId)) {
    throw new ApiError(400, "Invalid videoId");
  }

  // STEP 5: Find the existing video.
  const video = await Video.findById(videoId);

  if (!video) {
    throw new ApiError(404, "Video not found");
  }

  // STEP 6: Check video ownership.

  // Only the user who uploaded the video can update it.
  // Convert ObjectId into string before comparing.
  if (video.owner.toString() !== req.user._id.toString()) {
    throw new ApiError(403, "You are not authorized to update this video");
  }

  // STEP 7: Create an object to store updated fields.
  const updatedFields = {};

  // Add new title if provided.
  if (title !== undefined) {
    if (typeof title !== "string" || !title.trim()) {
      throw new ApiError(400, "Title cannot be empty");
    }
    updatedFields.title = title.trim();
  }

  // Add new description if provided.
  if (description !== undefined) {
    if (typeof description !== "string" || !description.trim()) {
      throw new ApiError(400, "Description cannot be empty");
    }
    updatedFields.description = description.trim();
  }

  // STEP 8: Upload new thumbnail if provided.
  if (thumbnailLocalPath) {
    const thumbnail = await uploadOnCloudinary(thumbnailLocalPath);

    // secure_url contains the uploaded image's URL.
    if (!thumbnail?.secure_url) {
      throw new ApiError(500, "Error while uploading new thumbnail");
    }

    // Add new thumbnail URL to updatedFields.
    updatedFields.thumbnail = thumbnail.secure_url;
  }

  // STEP 9: Update the video in MongoDB.
  const updatedVideo = await Video.findByIdAndUpdate(
    videoId,
    {
      $set: updatedFields, // $set updates only the fields provided.
    },
    {
      new: true, // new: true returns the updated document.
      runValidators: true, // Run schema validation during the update.
    }
  );

  // STEP 10: Check whether update was successful.
  if (!updatedVideo) {
    throw new ApiError(500, "Error while updating the video");
  }

  // STEP 11: Send updated video in response.
  return res
    .status(200)
    .json(new ApiResponse(200, updatedVideo, "Video updated successfully"));
});

const deleteVideo = asyncHandler(async (req, res) => {
  // STEP 1: Get videoId from URL parameters.
  const { videoId } = req.params;
  //TODO: delete video

  // STEP 2: Validate videoId.
  if (!isValidObjectId(videoId)) {
    throw new ApiError(400, "Invalid videoId");
  }

  // STEP 3: Find the video in MongoDB.
  const video = await Video.findById(videoId);

  if (!video) {
    throw new ApiError(404, "Video not found");
  }

  // STEP 4: Check whether the logged-in user owns this video.
  if (video.owner.toString() !== req.user._id.toString()) {
    throw new ApiError(403, "You are not authorized to delete this video");
  }

  // STEP 5: Delete the video from MongoDB.
  const deletedVideo = await Video.findByIdAndDelete(videoId);

  // STEP 6: Check whether deletion was successful.
  if (!deletedVideo) {
    throw new ApiError(500, "Unable to delete video");
  }

  // STEP 7: Send success response.
  return res
    .status(200)
    .json(new ApiResponse(200, deletedVideo, "Video deleted successfully"));
});

const togglePublishStatus = asyncHandler(async (req, res) => {
  // STEP 1: Get videoId from URL parameters.
  const { videoId } = req.params;

  // STEP 2: Validate videoId.
  if (!isValidObjectId(videoId)) {
    throw new ApiError(400, "Invalid videoId");
  }

  // STEP 3: Find the video.
  const video = await Video.findById(videoId);

  if (!video) {
    throw new ApiError(404, "Video not found");
  }

  // STEP 4: Check ownership.

  // Only the owner can change the publish status.
  if (video.owner.toString() !== req.user._id.toString()) {
    throw new ApiError(403, "You are not authorized to update this video");
  }

  // STEP 5: Change the publish status.
  // If currently true, change it to false.
  // If currently false, change it to true.
  const updatedVideo = await Video.findByIdAndUpdate(
    videoId,
    {
      $set: {
        isPublished: !video.isPublished,
      },
    },
    {
      new: true,
    }
  );

  // STEP 6: Check whether update was successful.
  if (!updatedVideo) {
    throw new ApiError(500, "Error while toggling publish status");
  }

  // STEP 7: Send updated video details.
  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        updatedVideo,
        "Video publish status toggled successfully"
      )
    );
});

export {
  getAllVideos,
  publishAVideo,
  getVideoById,
  updateVideo,
  deleteVideo,
  togglePublishStatus,
};
