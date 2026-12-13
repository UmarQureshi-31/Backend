import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { Video } from "../models/video.model.js";
import { User } from "../models/user.model.js";
import { Comment } from "../models/comment.model.js";
import { Like } from "../models/like.model.js";
import {
  uploadOnCloudinary,
  deleteFromCloudinary,
} from "../utils/cloudinary.js";
import mongoose, { isValidObjectId } from "mongoose";

const publishAVideo = asyncHandler(async (req, res) => {
  const { title, description } = req.body;

  if (!title || !description) {
    throw new ApiError(400, "title or description is required");
  }

  const videoFileLocalPath = req.files?.videoFile?.[0]?.path;
  const thumbnailFileLocalPath = req.files?.thumbnail?.[0]?.path;

  if (!videoFileLocalPath) {
    throw new ApiError(400, "videoFileLocalPath is required");
  }

  if (!thumbnailFileLocalPath) {
    throw new ApiError(400, "thumbnailFileLocalPath is required");
  }

  const videoFile = await uploadOnCloudinary(videoFileLocalPath);
  const thumbnail = await uploadOnCloudinary(thumbnailFileLocalPath);

  if (!videoFile) {
    throw new ApiError(400, "Video file not found");
  }

  if (!thumbnail) {
    throw new ApiError(400, "Thumbnail not found");
  }

  const video = await Video.create({
    title,
    description,
    thumbnail: {
      url: thumbnail.url,
      public_id: thumbnail.public_id,
    },
    videoFile: {
      url: videoFile.url,
      public_id: videoFile.public_id,
    },
    duration: videoFile.duration,
    owner: req.user?._id,
    isPublished: false,
  });

  return res
    .status(201)
    .json(new ApiResponse(201, video, "Video uploaded successfully"));
});

const getVideoById = asyncHandler(async (req, res) => {
  const { videoId } = req.params;

  if (!isValidObjectId(videoId)) {
    throw new ApiError(400, "Invalid videoId");
  }

  if (!isValidObjectId(req.user?._id)) {
    throw new ApiError(400, "Invalid userID");
  }

  const video = await Video.aggregate([
    {
      $match: {
        _id: new mongoose.Types.ObjectId(videoId),
      },
    },
    {
      $lookup: {
        from: "likes",
        localField: "_id",
        foreignField: "video",
        as: "likes",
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
            $lookup: {
              from: "subscriptions",
              localField: "_id",
              foreignField: "channel",
              as: "subscribers",
            },
          },
          {
            $addFields: {
              subscribersCount: {
                $size: "$subscribers",
              },
              isSubscribed: {
                $cond: {
                  if: {
                    $in: [req.user?._id, "$subscribers.subscriber"],
                  },
                  then: true,
                  else: false,
                },
              },
            },
          },
          {
            $project: {
              username: 1,
              "avatar.url": 1,
              subscribersCount: 1,
              isSubscribed: 1,
            },
          },
        ],
      },
    },
    {
      $addFields: {
        likescount: {
          $size: "$likes",
        },
        owner: {
          $first: "$owner",
        },
        isLiked: {
          $cond: {
            if: { $in: [req.user?._id, "$likes.likedBy"] },
            then: true,
            else: false,
          },
        },
      },
    },
    {
      $project: {
        title: 1,
        description: 1,
        views: 1,
        duration: 1,
        createdAt: 1,
        isPublished: 1,
        comments: 1,
        owner: 1,
        likescount: 1,
        isLiked: 1,
        "videoFile.url": 1,
      },
    },
  ]);

  if (!video.length) {
    throw new ApiError(500, "Failed to fetch video");
  }

  if (!video[0].isPublished && !video[0].owner._id.equals(req.user._id)) {
    throw new ApiError(403, "Video is not published yet!");
  }

  const updatedVideo = await Video.findByIdAndUpdate(
    videoId,
    {
      $inc: {
        views: 1,
      },
    },
    {
      returnDocument: "after",
    }
  );

  if (!updatedVideo) {
    throw new ApiError(404, "Video not found");
  }

  video[0].views = updatedVideo.views;

  await User.findByIdAndUpdate(req.user?._id, {
    $push: {
      watchHistory: videoId,
    },
  });

  return res
    .status(200)
    .json(new ApiResponse(200, video[0], "Video details fetched sucessfully"));
});

const updatedVideo = asyncHandler(async (req, res) => {
  const { title, description } = req.body;
  const { videoId } = req.params;

  if (!isValidObjectId(videoId)) {
    throw new ApiError(400, "Invalid videoID");
  }

  if (typeof title !== "string" || typeof description !== "string") {
    throw new ApiError(400, "title or description is undefined!");
  }

  if (!title.trim() || !description.trim()) {
    throw new ApiError(400, "title or description are required");
  }

  if (!isValidObjectId(req.user?._id)) {
    throw new ApiError(400, "Invalid userID");
  }

  const video = await Video.findById(videoId);

  if (!video) {
    throw new ApiError(404, "No video found!");
  }

  if (!video.owner.equals(req.user?._id)) {
    throw new ApiError(403, "Only owner can edit this video!");
  }

  const thumbnailFileLocalPath = req.file?.path;
  let thumbnailToDelete = null;

  if (thumbnailFileLocalPath) {
    thumbnailToDelete = video.thumbnail.public_id;
    const updatedThumbnail = await uploadOnCloudinary(thumbnailFileLocalPath);
    if (!updatedThumbnail) {
      throw new ApiError(400, "Thumbanil not found");
    }
    video.thumbnail.public_id = updatedThumbnail.public_id;
    video.thumbnail.url = updatedThumbnail.url;
  }

  video.title = title;
  video.description = description;

  await video.save();

  if (thumbnailToDelete) {
    const deletion = await deleteFromCloudinary(thumbnailToDelete);
    if (deletion?.result !== "ok") {
      console.error(
        "Old thumbnail could not be deleted: ",
        thumbnailToDelete,
        deletion
      );
    }
  }

  return res
    .status(200)
    .json(new ApiResponse(200, video, "Video updated sucessfully"));
});

const deleteVideo = asyncHandler(async (req, res) => {
  const { videoId } = req.params;

  if (!isValidObjectId(videoId)) {
    throw new ApiError(400, "Invalid videoId");
  }

  if (!isValidObjectId(req.user?._id)) {
    throw new ApiError(400, "Invalid userId");
  }

  const video = await Video.findById(videoId);

  if (!video) {
    throw new ApiError(404, "Video not found!");
  }

  if (!video.owner.equals(req.user?._id)) {
    throw new ApiError(403, "You are not allowed to delete this video");
  }

  const deletedVideo = await Video.findByIdAndDelete(video?._id);

  if (!deletedVideo) {
    throw new ApiError(400, "Failed to delete the video please try again");
  }

  await Like.deleteMany({
    video: videoId,
  });

  await Comment.deleteMany({
    video: videoId,
  });

  const videoDeletation = await deleteFromCloudinary(
    video.videoFile.public_id,
    "video"
  );

  if (
    videoDeletation?.result !== "ok" &&
    videoDeletation?.result !== "not found"
  ) {
    console.error("Video file cannot be deleted: ", videoDeletation);
  }

  const thumbnailDeletation = await deleteFromCloudinary(
    video.thumbnail.public_id,
    "image"
  );

  if (
    thumbnailDeletation?.result !== "ok" &&
    thumbnailDeletation?.result !== "not found"
  ) {
    console.error("thumbanil could not be deleted: ", thumbnailDeletation);
  }

  return res
    .status(200)
    .json(new ApiResponse(200, {}, "Video deleted sucessfully"));
});

const getAllVideos = asyncHandler(async (req, res) => {
  const { page, limit, query, sortBy, sortType, userId } = req.query;

  const pageNumber = Math.max(1, Number(page) || 1);
  const limitNumber = Math.min(100, Math.max(1, Number(limit) || 10));

  const pipeline = [];

  if (query) {
    pipeline.push({
      $match: {
        title: {
          $regex: query,
          $options: "i",
        },
      },
    });
  }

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

  pipeline.push({
    $match: {
      isPublished: true,
    },
  });

  const allowedSortFields = ["createdAt", "views", "title"];
  const sortField = allowedSortFields.includes(sortBy) ? sortBy : "createdAt";

  pipeline.push({
    $sort: {
      [sortField]: Number(sortType) === 1 ? 1 : -1,
    },
  });

  const options = {
    page: pageNumber,
    limit: limitNumber,
  };

  const videos = await Video.aggregatePaginate(
    Video.aggregate(pipeline),
    options
  );

  return res
    .status(200)
    .json(new ApiResponse(200, videos, "Videos fetched successfully"));
});

const togglePublishStatus = asyncHandler(async (req, res) => {
  const { videoId } = req.params;

  if (!isValidObjectId(videoId)) {
    throw new ApiError(400, "Invalid videoId");
  }

  if (!isValidObjectId(req.user?._id)) {
    throw new ApiError(400, "Invalid userId");
  }

  const video = await Video.findById(videoId);

  if (!video) {
    throw new ApiError(404, "Video not found");
  }

  if (!video.owner.equals(req.user?._id)) {
    throw new ApiError(403, "Only owner can edit this video");
  }

  video.isPublished = !video.isPublished;
  await video.save();

  return res
    .status(200)
    .json(
      new ApiResponse(200, video, "Video publish status changed sucessfully")
    );
});

export {
  publishAVideo,
  getVideoById,
  updatedVideo,
  deleteVideo,
  getAllVideos,
  togglePublishStatus,
};
