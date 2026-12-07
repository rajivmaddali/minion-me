const studio = require('./transform');
module.exports = (req,res) => studio.healthHandler(req,res);
