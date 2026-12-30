'use strict';
// The page of a program that believes to run on another system (see COMMANDER_TEST_PLATFORM in hidden.js).
Object.defineProperty(process, 'platform', { value: process.env.COMMANDER_TEST_PLATFORM });
require('../../src/main/preload.js');
