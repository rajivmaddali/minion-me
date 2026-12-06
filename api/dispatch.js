const studio = require('./transform');
module.exports = (req,res) => studio.deliveryHandler(req,res,'dispatch');
module.exports.config = {api:{bodyParser:false}};
