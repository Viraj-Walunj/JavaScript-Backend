import mongoose from "mongoose";
import { Video } from "../models/video.model.js";
import { Like } from "../models/like.model.js";
import { Subscription } from "../models/subscription.model.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const getChannelStats = asyncHandler(async (req, res) => {
  // TODO: Get the channel stats like total video views, total subscribers, total videos, total likes etc.
  // 1.Get Channel ID from logged-in user
  const channelId = req.user?._id;

  if (!channelId) {
    throw new ApiError(401, "Unauthorized request");
  }

  // Convert the channelId string into a MongoDB ObjectId for aggregation matching
  const channelObjectId = new mongoose.Types.ObjectId(channelId);

  //Aggregate pipeline to calculate all stats in one query
  const stats = await Video.aggregate([
    {
      // Filter video belongings to current channel
      $match: {
        owner: channelObjectId,
      },
    },
    {
      //2.Group all videos to calculate total views and collect video IDs
      $group: {
        _id: null, // Sum the "views" field across all matched videos
        totalVideoViews: { $sum: "$views" },
        totalVideos: { $sum: 1 },
        videoIds: { $push: "$_id" },
      },
    },

    //3.Total Subscribers

    // {
    //   $lookup: {
    //     from: "subscriptions",
    //     localField: "_id",
    //     foreignField: "channel",
    //     as: "subscribers",

    //     pipeline: [
    //       {
    //         $match: {
    //           channel: new mongoose.Types.ObjectId(channelId),
    //         },
    //       },
    //     ],
    //   },
    // },

    //OR

    {
      $lookup: {
        from: Subscription.collection.name, // Dynamically get the exact collection name ("subscriptions") from the model
        as: "subscribers",

        pipeline: [
          {
            $match: {
              channel: channelObjectId,
            },
          },
        ],
      },
    },

    //4.Total Likes across all videos
    {
      $lookup: {
        from: Like.collection.name, // Dynamically get the exact collection name ("likes") from the model
        localField: "videoIds",
        foreignField: "video",
        as: "totalLikes",
      },
    },

    //5.Final projection to shape the output
    {
      $project: {
        _id: 0,
        totalSubscribers: { $size: "$subscribers" },
        totalVideos: 1,
        totalVideoViews: 1,
        totalLikes: { $size: "$totalLikes" },
      },
    },
  ]);

  //Check if the channel has uploaded any videos
  // If stats is empty, the channel has 0 uploaded videos (so $match returned nothing)
  if (!stats.length) {
    // Separately count subscribers since a channel can have subscribers without videos
    const totalSubscribers = await Subscription.countDocuments({
      channel: channelObjectId,
    });

    // If stats array is empty, it means no videos are subscribers were found.
    // We still return 200 with zero counts
    return res.status(200).json(
      new ApiResponse(
        200,
        {
          totalSubscribers,
          totalVideos: 0,
          totalVideoViews: 0,
          totalLikes: 0,
        },
        "Channel stats fetched successfully with zero counts"
      )
    );
  }

  //Return the response (send the first/only element of the stats array)
  return res
    .status(200)
    .json(
      new ApiResponse(200, stats[0], "Channel statistics fetched successfully")
    );
});

const getChannelVideos = asyncHandler(async (req, res) => {
  // TODO: Get all the videos uploaded by the channel
  //1.Get Channel ID and Pagination Parameters
  const channelId = req.user?._id; //Get ID of Logged-in channel owner

  if (!channelId) {
    //This check is mostly redundant if verifyJWT works, but good for safety
    throw new ApiError(401, "Channel ID not found. User is not authenticated");
  }

  // Convert the channelId string into a MongoDB ObjectId for aggregation matching
  const channelObjectId = new mongoose.Types.ObjectId(channelId);

  const { page = 1, limit = 10 } = req.query;

  //Convert page and limit to numbers
  //   const pageNumber = parseInt(page, 10);
  //   const limitNumber = parseInt(limit, 10);
  //OR
  const pageNumber = Number(page);
  const limitNumber = Number(limit);

  //Validate pagination parameters
  if (
    !Number.isInteger(pageNumber) ||
    !Number.isInteger(limitNumber) ||
    pageNumber < 1 ||
    limitNumber < 1 ||
    limitNumber > 100
  ) {
    throw new ApiError(400, "Invalid pagination parameters");
  }

  //2.Define the Aggregation Pipeline
  const pipeline = [
    {
      //Match video belonging to the current channel owner
      $match: {
        // owner: new mongoose.Types.ObjectId(channelId) -> if this then no need to write this -> (const channelObjectId = new mongoose.Types.ObjectId(channelId))
        //Or
        owner: channelObjectId,
      },
    },

    {
      //Sort by creation date (newest first)
      $sort: {
        createdAt: -1,
      },
    },

    {
      //Final projection to select necessary video fields
      $project: {
        videoFile: 1,
        thumbnail: 1,
        title: 1,
        description: 1,
        duration: 1,
        views: 1,
        isPublished: 1,
        createdAt: 1,
      },
    },
  ];

  //3.Set up aggrgation and pagiation
  //Create aggregation query
  const videoAggregate = Video.aggregate(pipeline);

  //Pagination options
  const options = {
    page: pageNumber,
    limit: limitNumber,
    customLabels: {
      docs: "videos", // rename the default "docs" array to "videos"
    },
  };

  // Execute the aggregation with pagination using mongoose-aggregate-paginate-v2
  const result = await Video.aggregatePaginate(videoAggregate, options);

  //4.Return response
  return res
    .status(200)
    .json(new ApiResponse(200, result, "Channel video fetched successfully"));
});

export { getChannelStats, getChannelVideos };
