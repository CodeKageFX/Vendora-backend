/**
 * Database seeding script for Universities
 * Usage: node src/utils/seedUniversities.js
 */
require('dotenv').config();
const mongoose = require('mongoose');
const University = require('../models/University');
const connectDB = require('../config/database');
const logger = require('./logger');

const MOCK_UNIVERSITIES = [
  {
    name: "Lagos State University of Science and Technology",
    shortName: "Lasustech",
    location: "Ikorodu, Lagos State",
  },
  {
    name: "Federal University of Technology, Akure",
    shortName: "FUTA",
    location: "Akure, Ondo State",
  },
  {
    name: "University of Lagos",
    shortName: "UNILAG",
    location: "Akoka, Lagos State",
  },
  {
    name: "University of Ibadan",
    shortName: "UI",
    location: "Ibadan, Oyo State",
  },
  {
    name: "Obafemi Awolowo University",
    shortName: "OAU",
    location: "Ile-Ife, Osun State",
  },
  {
    name: "University of Benin",
    shortName: "UNIBEN",
    location: "Benin City, Edo State",
  },
];

const seedDB = async () => {
  try {
    // Connect to database
    await connectDB();

    logger.info('Starting university database seeding...');

    // Clear existing active universities or check if they exist
    const count = await University.countDocuments();
    if (count > 0) {
      logger.info(`Database already has ${count} university records. Skipping seeding.`);
      process.exit(0);
    }

    // Insert mock universities
    await University.insertMany(MOCK_UNIVERSITIES);
    logger.info('Successfully seeded universities into database!');
    
    process.exit(0);
  } catch (error) {
    logger.error(`Error seeding database: ${error.message}`);
    process.exit(1);
  }
};

seedDB();
