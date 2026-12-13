import { v2 as cloudinary } from "cloudinary";
import fs from "fs";
import dotenv from "dotenv";
dotenv.config({
  path: "./.env",
});

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const uploadOnCloudinary = async (localFilePath) => {
  try {
    if (!localFilePath) return null;

    // upload the file on cloudinary
    const response = await cloudinary.uploader.upload(localFilePath, {
      resource_type: "auto",
    });

    // file has been sucessfully uploaded
    // console.log("file is uploaded on cloudinary", response.url);
    fs.unlinkSync(localFilePath);
    // console.log("\n \n Cloudinary response object: ", response);
    return response;
  } catch (error) {
    console.log("CLOUDINARY UPLOAD ERROR: ", error);
    if (fs.existsSync(localFilePath)) {
      fs.unlinkSync(localFilePath); // remove the locally saved temporary file as the upload operation got failed
    }

    return null;
  }
};

const deleteFromCloudinary = async (publicID, resourceType = "image") => {
  try {
    if (!publicID) return null;

    const response = await cloudinary.uploader.destroy(publicID, {
      resource_type: resourceType,
    });

    return response;
  } catch (error) {
    console.log("CLOUDINARY DELETE ERROR:", error);
    return null;
  }
};

export { uploadOnCloudinary, deleteFromCloudinary };
